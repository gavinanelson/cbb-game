import { useMemo, useState } from "react";

import { CharacterAvatar } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";
import { initialRotationMinutes, roster } from "./preview-model.js";
import "./management-prototypes.css";

export const MANAGEMENT_PROTOTYPE_IDS = [
  "rotation-a",
  "rotation-b",
  "rotation-b-reset",
  "rotation-c",
  "roster-a",
  "roster-b",
  "recruiting-a",
  "recruiting-b",
  "player-a",
  "player-b"
] as const;

export type ManagementPrototypeId = (typeof MANAGEMENT_PROTOTYPE_IDS)[number];

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

interface PlayerManagementData {
  morale: string;
  moraleTone: Tone;
  chemistry: number;
  development: string;
  nil: string;
  draft: string;
  transfer: string;
  fatigue: string;
  fatigueTone: Tone;
  roleSatisfaction: string;
  roleTone: Tone;
  primaryStats: readonly string[];
}

interface Recruit {
  id: string;
  rank: number;
  name: string;
  position: string;
  classYear: string;
  height: string;
  rating: string;
  archetype: string;
  interest: string;
  interestTone: Tone;
  leader: string;
  commitment: string;
  attention: number;
  visit: string;
  nil: string;
  trend: string;
  priority: string;
  relationship: string;
  stability: string;
  fit: string;
  projectedRole: string;
}

interface Lineup {
  id: string;
  name: string;
  purpose: string;
  usage: number;
  players: readonly string[];
  offense: string;
  defense: string;
  net: string;
  chemistry: string;
  sample: string;
  strength: string;
  weakness: string;
}

const playerManagement: Record<string, PlayerManagementData> = {
  "marcus-cole": {
    morale: "Very good",
    moraleTone: "success",
    chemistry: 88,
    development: "+3 · creator",
    nil: "$182k · fair",
    draft: "Late 2nd",
    transfer: "Very low",
    fatigue: "Managed",
    fatigueTone: "success",
    roleSatisfaction: "Thriving",
    roleTone: "success",
    primaryStats: ["16.8 PPG", "7.4 APG", "2.1 TOV", "38% 3P", "26% USG"]
  },
  "tariq-benton": {
    morale: "Good",
    moraleTone: "success",
    chemistry: 84,
    development: "+1 · defense",
    nil: "$116k · fair",
    draft: "Return likely",
    transfer: "Low",
    fatigue: "Limit 28",
    fatigueTone: "warning",
    roleSatisfaction: "Satisfied",
    roleTone: "success",
    primaryStats: ["11.4 PPG", "4.8 RPG", "36% 3P", "+4.7 DEF"]
  },
  "jalen-okafor": {
    morale: "Very good",
    moraleTone: "success",
    chemistry: 86,
    development: "+5 · rim defense",
    nil: "$154k · value",
    draft: "Top 45 watch",
    transfer: "Very low",
    fatigue: "Fresh",
    fatigueTone: "success",
    roleSatisfaction: "Thriving",
    roleTone: "success",
    primaryStats: ["13.2 PPG", "8.7 RPG", "2.1 BLK", "61% FG"]
  },
  "andres-reyes": {
    morale: "Concerned",
    moraleTone: "warning",
    chemistry: 73,
    development: "+2 · shooting",
    nil: "$105k · under",
    draft: "Return likely",
    transfer: "Moderate",
    fatigue: "Elevated",
    fatigueTone: "warning",
    roleSatisfaction: "Wants creator reps",
    roleTone: "warning",
    primaryStats: ["12.6 PPG", "3.1 APG", "39% 3P", "56% TS"]
  },
  "noah-ford": {
    morale: "Stable",
    moraleTone: "info",
    chemistry: 91,
    development: "Plateau · IQ",
    nil: "$84k · fair",
    draft: "Return likely",
    transfer: "Very low",
    fatigue: "Managed",
    fatigueTone: "success",
    roleSatisfaction: "Satisfied",
    roleTone: "success",
    primaryStats: ["8.9 PPG", "6.4 RPG", "3.2 APG", "+6.1 NET"]
  },
  "eli-kline": {
    morale: "Rising",
    moraleTone: "success",
    chemistry: 78,
    development: "+7 · shooting",
    nil: "$72k · value",
    draft: "Not projected",
    transfer: "Low",
    fatigue: "Fresh",
    fatigueTone: "success",
    roleSatisfaction: "Exceeding promise",
    roleTone: "success",
    primaryStats: ["9.8 PPG", "3.7 RPG", "41% 3P", "59% TS"]
  },
  "darius-morris": {
    morale: "Uneasy",
    moraleTone: "warning",
    chemistry: 69,
    development: "+4 · handle",
    nil: "$38k · fair",
    draft: "Not projected",
    transfer: "Elevated",
    fatigue: "Fresh",
    fatigueTone: "success",
    roleSatisfaction: "Wants 20+ min",
    roleTone: "warning",
    primaryStats: ["5.7 PPG", "2.9 APG", "1.7 TOV", "31% 3P"]
  },
  "caleb-shaw": {
    morale: "Stable",
    moraleTone: "info",
    chemistry: 82,
    development: "+1 · rebounding",
    nil: "$41k · fair",
    draft: "Return likely",
    transfer: "Low",
    fatigue: "Fresh",
    fatigueTone: "success",
    roleSatisfaction: "Satisfied",
    roleTone: "success",
    primaryStats: ["4.6 PPG", "5.3 RPG", "0.8 BLK", "57% FG"]
  },
  "luca-wynn": {
    morale: "Committed",
    moraleTone: "success",
    chemistry: 62,
    development: "+6 · strength",
    nil: "$18k · fair",
    draft: "Not projected",
    transfer: "Low",
    fatigue: "Fresh",
    fatigueTone: "success",
    roleSatisfaction: "Redshirt accepted",
    roleTone: "success",
    primaryStats: ["Redshirt", "+6 development", "73 SHO", "75 REB"]
  },
  "owen-hart": {
    morale: "Concerned",
    moraleTone: "warning",
    chemistry: 66,
    development: "+2 · decision",
    nil: "$22k · fair",
    draft: "Not projected",
    transfer: "Moderate",
    fatigue: "Unavailable",
    fatigueTone: "neutral",
    roleSatisfaction: "Academic hold",
    roleTone: "warning",
    primaryStats: ["3 games", "4.1 PPG", "34% 3P", "1.8 APG"]
  }
};

const recruits: readonly Recruit[] = [
  {
    id: "malik-sloan",
    rank: 18,
    name: "Malik Sloan",
    position: "PG",
    classYear: "HS Sr",
    height: "6′3″",
    rating: "88–93",
    archetype: "Explosive lead creator",
    interest: "High",
    interestTone: "success",
    leader: "North Harbor",
    commitment: "Open · top 3",
    attention: 16,
    visit: "Nov 14",
    nil: "$210–260k",
    trend: "↑ gained on Coast State",
    priority: "Coach trust + early role",
    relationship: "Strong · staff contact leads field",
    stability: "Open but narrowing",
    fit: "A · successor to Marcus Cole",
    projectedRole: "Rotation guard immediately"
  },
  {
    id: "devon-ivey",
    rank: 31,
    name: "Devon Ivey",
    position: "SF",
    classYear: "HS Sr",
    height: "6′7″",
    rating: "84–90",
    archetype: "Two-way slashing wing",
    interest: "Medium-high",
    interestTone: "success",
    leader: "Auburn Hills",
    commitment: "Open · top 5",
    attention: 12,
    visit: "Available",
    nil: "$145–190k",
    trend: "↑ visit window opened",
    priority: "Player development",
    relationship: "Good · assistant-led",
    stability: "Leader is vulnerable",
    fit: "A− · wing minutes open next year",
    projectedRole: "Sixth man, starter upside"
  },
  {
    id: "anton-bekker",
    rank: 47,
    name: "Anton Bekker",
    position: "C",
    classYear: "Intl U19",
    height: "6′11″",
    rating: "82–89",
    archetype: "Stretch rim protector",
    interest: "Medium",
    interestTone: "info",
    leader: "Lakehurst Tech",
    commitment: "Open",
    attention: 8,
    visit: "Not scheduled",
    nil: "$120–160k",
    trend: "→ scouting confidence up",
    priority: "Style + pro pathway",
    relationship: "Developing",
    stability: "Wide-open race",
    fit: "A · future frontcourt spacing",
    projectedRole: "Backup center year one"
  },
  {
    id: "trey-hollis",
    rank: 63,
    name: "Trey Hollis",
    position: "SG",
    classYear: "HS Sr",
    height: "6′5″",
    rating: "81–86",
    archetype: "Movement shooter",
    interest: "High",
    interestTone: "success",
    leader: "North Harbor",
    commitment: "Soft commit",
    attention: 10,
    visit: "Completed",
    nil: "$80–110k",
    trend: "↑ visit exceeded expectations",
    priority: "Offensive fit",
    relationship: "Very strong",
    stability: "Likely to hold",
    fit: "B+ · overlaps Eli Kline",
    projectedRole: "Bench shooting specialist"
  },
  {
    id: "cameron-vale",
    rank: 78,
    name: "Cameron Vale",
    position: "PF",
    classYear: "HS Sr",
    height: "6′9″",
    rating: "79–85",
    archetype: "Switchable connector",
    interest: "Medium",
    interestTone: "info",
    leader: "Port Mason",
    commitment: "Open",
    attention: 6,
    visit: "Available",
    nil: "$70–105k",
    trend: "↓ leader increased attention",
    priority: "Conference contention",
    relationship: "Average",
    stability: "Port Mason gaining",
    fit: "A− · Noah Ford succession",
    projectedRole: "Development rotation"
  },
  {
    id: "jaylen-price",
    rank: 112,
    name: "Jaylen Price",
    position: "PG",
    classYear: "HS Sr",
    height: "6′1″",
    rating: "77–84",
    archetype: "Point-of-attack defender",
    interest: "Very high",
    interestTone: "success",
    leader: "North Harbor",
    commitment: "Open",
    attention: 4,
    visit: "Not needed yet",
    nil: "$35–55k",
    trend: "→ contingency holding",
    priority: "Playing time",
    relationship: "Strong",
    stability: "Waiting on offer",
    fit: "B · duplicates Darius Morris",
    projectedRole: "Reserve guard"
  }
];

const lineups: readonly Lineup[] = [
  {
    id: "starters",
    name: "Starting five",
    purpose: "Open halves · establish size",
    usage: 34,
    players: [
      "Marcus Cole",
      "Tariq Benton",
      "Andrés Reyes",
      "Noah Ford",
      "Jalen Okafor"
    ],
    offense: "116.8",
    defense: "101.9",
    net: "+14.9",
    chemistry: "91",
    sample: "186 poss",
    strength: "Ball security · rim pressure",
    weakness: "Only two high-volume shooters"
  },
  {
    id: "bench",
    name: "First bench unit",
    purpose: "First-half bridge",
    usage: 20,
    players: [
      "Darius Morris",
      "Andrés Reyes",
      "Eli Kline",
      "Noah Ford",
      "Caleb Shaw"
    ],
    offense: "108.4",
    defense: "105.8",
    net: "+2.6",
    chemistry: "78",
    sample: "94 poss",
    strength: "Pace · offensive rebounding",
    weakness: "Turnovers without Marcus"
  },
  {
    id: "closing",
    name: "Closing lineup",
    purpose: "Final 4:00 · close games",
    usage: 18,
    players: [
      "Marcus Cole",
      "Tariq Benton",
      "Andrés Reyes",
      "Eli Kline",
      "Jalen Okafor"
    ],
    offense: "121.2",
    defense: "104.3",
    net: "+16.9",
    chemistry: "84",
    sample: "71 poss",
    strength: "Four creators · spacing",
    weakness: "Defensive rebounding"
  },
  {
    id: "defense",
    name: "Defensive stop",
    purpose: "After timeout · protect lead",
    usage: 10,
    players: [
      "Marcus Cole",
      "Tariq Benton",
      "Eli Kline",
      "Noah Ford",
      "Jalen Okafor"
    ],
    offense: "109.7",
    defense: "96.8",
    net: "+12.9",
    chemistry: "88",
    sample: "58 poss",
    strength: "Switch 1–4 · rim protection",
    weakness: "Limited self-creation"
  },
  {
    id: "small",
    name: "Small + shooting",
    purpose: "Chase points · switch all",
    usage: 12,
    players: [
      "Marcus Cole",
      "Darius Morris",
      "Andrés Reyes",
      "Eli Kline",
      "Noah Ford"
    ],
    offense: "119.5",
    defense: "111.2",
    net: "+8.3",
    chemistry: "74",
    sample: "42 poss",
    strength: "Five-out driving lanes",
    weakness: "Rim defense · fatigue"
  },
  {
    id: "foul",
    name: "Foul-trouble cover",
    purpose: "Okafor unavailable",
    usage: 6,
    players: [
      "Marcus Cole",
      "Tariq Benton",
      "Eli Kline",
      "Noah Ford",
      "Caleb Shaw"
    ],
    offense: "106.9",
    defense: "103.7",
    net: "+3.2",
    chemistry: "80",
    sample: "31 poss",
    strength: "Stable defensive floor",
    weakness: "Low paint scoring"
  }
];

const conceptMetadata: Record<
  ManagementPrototypeId,
  {
    code: string;
    workflow: string;
    title: string;
    subtitle: string;
    mode: string;
  }
> = {
  "rotation-a": {
    code: "A",
    workflow: "Rotations",
    title: "Minute allocation",
    subtitle:
      "Set exact player targets; the workspace traces every minute to its lineup and relationship consequences.",
    mode: "Exact targets"
  },
  "rotation-b": {
    code: "B",
    workflow: "Rotations",
    title: "Rotation timeline",
    subtitle:
      "Build a typical 40-minute game through readable player stints and substitution moments.",
    mode: "Game flow"
  },
  "rotation-b-reset": {
    code: "B2",
    workflow: "Rotations",
    title: "Rotation timeline",
    subtitle:
      "Build the substitution plan, verify all 200 minutes, and trace the consequences for the selected player.",
    mode: "Visual reset benchmark"
  },
  "rotation-c": {
    code: "C",
    workflow: "Rotations",
    title: "Lineup-first builder",
    subtitle:
      "Define the units you trust, allocate their use, then review the individual minutes they create.",
    mode: "Coaching intent"
  },
  "roster-a": {
    code: "A",
    workflow: "Roster",
    title: "Hierarchy ledger",
    subtitle:
      "Scan the roster by role tier and resolve each player's story in a persistent contextual inspector.",
    mode: "Weekly scan"
  },
  "roster-b": {
    code: "B",
    workflow: "Roster",
    title: "Depth map",
    subtitle:
      "Read positional depth, role competition, and class succession as one connected roster structure.",
    mode: "Program building"
  },
  "recruiting-a": {
    code: "A",
    workflow: "Recruiting",
    title: "Priority board",
    subtitle:
      "Compare the pursuit-critical facts, then preview a precise recruiting action beside its cost and effect.",
    mode: "Board operations"
  },
  "recruiting-b": {
    code: "B",
    workflow: "Recruiting",
    title: "Class construction",
    subtitle:
      "Start with the roster holes and build a coherent class instead of chasing an isolated ranking.",
    mode: "Needs first"
  },
  "player-a": {
    code: "A",
    workflow: "Player profile",
    title: "Coach's decision brief",
    subtitle:
      "Interpret the player's situation first, with the raw ratings, stats, and history available in stable tabs.",
    mode: "Decision first"
  },
  "player-b": {
    code: "B",
    workflow: "Player profile",
    title: "Season cockpit",
    subtitle:
      "Connect role, performance, relationships, development, NIL, and draft movement across the season.",
    mode: "Cause + trajectory"
  }
};

function isPrototypeId(value: string | null): value is ManagementPrototypeId {
  return MANAGEMENT_PROTOTYPE_IDS.includes(value as ManagementPrototypeId);
}

export function resolveManagementPrototype(
  value: string | null
): ManagementPrototypeId | undefined {
  if (value === "management") {
    return "rotation-a";
  }
  return isPrototypeId(value) ? value : undefined;
}

function statusTone(value: Tone): string {
  return `mgmt-status mgmt-status--${value}`;
}

function Status({
  children,
  tone = "neutral"
}: {
  children: React.ReactNode;
  tone?: Tone;
}): React.JSX.Element {
  return <span className={statusTone(tone)}>{children}</span>;
}

function playerById(id: string) {
  return roster.find((player) => player.id === id) ?? roster[0]!;
}

function playerByName(name: string) {
  return roster.find((player) => player.name === name) ?? roster[0]!;
}

function CompactPlayer({
  id,
  status
}: {
  id: string;
  status?: React.ReactNode;
}): React.JSX.Element {
  const player = playerById(id);
  return (
    <span className="mgmt-player-ref">
      <CharacterAvatar
        appearance={player.appearance}
        badge={player.number}
        identityKey={player.id}
        name={player.name}
        size="row"
      />
      <span className="mgmt-player-ref__copy">
        <strong>{player.name}</strong>
        <small>
          {player.position} · {player.classYear} · {player.overall} OVR
        </small>
      </span>
      {status === undefined ? null : (
        <span className="mgmt-player-ref__status">{status}</span>
      )}
    </span>
  );
}

function RecruitIdentity({
  recruit,
  compact = false
}: {
  recruit: Recruit;
  compact?: boolean;
}): React.JSX.Element {
  return (
    <span
      className={`mgmt-player-ref mgmt-player-ref--recruit${
        compact ? " mgmt-player-ref--compact" : ""
      }`}
    >
      <CharacterAvatar
        badge={String(recruit.rank)}
        identityKey={recruit.id}
        name={recruit.name}
        role="prospect"
        size="row"
      />
      <span className="mgmt-player-ref__copy">
        <strong>{recruit.name}</strong>
        <small>
          {recruit.position} · {recruit.height} · {recruit.archetype}
        </small>
      </span>
    </span>
  );
}

function ManagementRail({ workflow }: { workflow: string }): React.JSX.Element {
  const groups = [
    {
      label: "Home",
      links: [
        ["WK", "Week Dashboard"],
        ["IN", "Inbox & News"],
        ["RC", "Recruiting"]
      ]
    },
    {
      label: "Team management",
      links: [
        ["TM", "My Team"],
        ["RT", "Rotations"],
        ["PD", "Practice & Development"],
        ["NR", "NIL & Retention"]
      ]
    },
    {
      label: "Program",
      links: [
        ["PO", "Program Overview"],
        ["FB", "Finances & Boosters"]
      ]
    },
    {
      label: "League",
      links: [
        ["LG", "League Overview"],
        ["RK", "Rankings"]
      ]
    }
  ] as const;
  const activeLabel =
    workflow === "Rotations"
      ? "Rotations"
      : workflow === "Roster" || workflow === "Player profile"
        ? "My Team"
        : "Recruiting";
  return (
    <aside className="mgmt-rail" aria-label="Application navigation">
      <div className="mgmt-rail__program">
        <ProgramMark
          decorative
          displayName="North Harbor University"
          monogram="NH"
        />
        <span>
          <small>Atlantic Foundry</small>
          <strong>North Harbor</strong>
          <small>Coach Avery Price</small>
        </span>
      </div>
      <nav>
        {groups.map((group) => (
          <section className="mgmt-rail__group" key={group.label}>
            <h2>{group.label}</h2>
            {group.links.map(([code, label]) => (
              <button
                aria-current={label === activeLabel ? "page" : undefined}
                className={label === activeLabel ? "is-active" : undefined}
                key={label}
                type="button"
              >
                <span>{code}</span>
                {label}
                {label === "Recruiting" ? <small>3</small> : null}
                {label === "NIL & Retention" ? <small>1</small> : null}
              </button>
            ))}
          </section>
        ))}
      </nav>
      <div className="mgmt-rail__footer">
        <span className="mgmt-save-light" />
        <span>
          <strong>Local save</strong>
          <small>Prototype · changes not saved</small>
        </span>
      </div>
    </aside>
  );
}

function PrototypeNavigator({
  concept,
  onChange
}: {
  concept: ManagementPrototypeId;
  onChange: (concept: ManagementPrototypeId) => void;
}): React.JSX.Element {
  const index = MANAGEMENT_PROTOTYPE_IDS.indexOf(concept);
  const previous =
    MANAGEMENT_PROTOTYPE_IDS[
      (index - 1 + MANAGEMENT_PROTOTYPE_IDS.length) %
        MANAGEMENT_PROTOTYPE_IDS.length
    ]!;
  const next =
    MANAGEMENT_PROTOTYPE_IDS[(index + 1) % MANAGEMENT_PROTOTYPE_IDS.length]!;
  return (
    <div className="mgmt-concept-nav">
      <button
        aria-label="Previous management concept"
        onClick={() => onChange(previous)}
        type="button"
      >
        ←
      </button>
      <label>
        <small>Management concept</small>
        <button
          aria-label={`${conceptMetadata[concept].workflow} ${conceptMetadata[concept].code}: ${conceptMetadata[concept].title}`}
          className="mgmt-concept-trigger"
          type="button"
        >
          <span>
            {conceptMetadata[concept].workflow} {conceptMetadata[concept].code}
          </span>
          <strong>{conceptMetadata[concept].title}</strong>
        </button>
      </label>
      <span>
        {index + 1}/{MANAGEMENT_PROTOTYPE_IDS.length}
      </span>
      <button
        aria-label="Next management concept"
        onClick={() => onChange(next)}
        type="button"
      >
        →
      </button>
    </div>
  );
}

function PrototypeShell({
  children,
  concept,
  onChange
}: {
  children: React.ReactNode;
  concept: ManagementPrototypeId;
  onChange: (concept: ManagementPrototypeId) => void;
}): React.JSX.Element {
  const meta = conceptMetadata[concept];
  return (
    <div
      className="management-prototype"
      data-concept={concept}
      data-program-theme="north-harbor"
    >
      <ManagementRail workflow={meta.workflow} />
      <header className="mgmt-season">
        <div className="mgmt-history-controls">
          <button aria-label="Back" type="button">
            ←
          </button>
          <button aria-label="Forward" disabled type="button">
            →
          </button>
        </div>
        <div className="mgmt-season__context">
          <small>2026–27 season</small>
          <strong>Week 18 · Jan 24, 2027</strong>
          <span>North Harbor · 17–4 (8–2)</span>
        </div>
        <PrototypeNavigator concept={concept} onChange={onChange} />
        <button className="mgmt-season-tool" type="button">
          Tasks <span>2</span>
        </button>
        <button className="mgmt-advance" type="button">
          Advance to Week 19
        </button>
      </header>
      <div className="mgmt-ribbon">
        <span className="mgmt-ribbon__tag">CONCEPT {meta.code}</span>
        <strong>{meta.workflow.toUpperCase()}</strong>
        <span>{meta.mode}</span>
        <span className="mgmt-ribbon__spacer" />
        <span>Same roster · same projections</span>
        <strong>REVIEW MODE</strong>
      </div>
      <main className="mgmt-main">
        <header className="mgmt-page-header">
          <div>
            <span className="mgmt-kicker">
              {meta.workflow} / interaction study
            </span>
            <h1>{meta.title}</h1>
            <p>{meta.subtitle}</p>
          </div>
          <div className="mgmt-page-actions">
            <Status tone="info">High-fidelity prototype</Status>
            <button type="button">Comparison notes</button>
            <button className="mgmt-primary-action" type="button">
              Save plan
            </button>
          </div>
        </header>
        <div className="mgmt-workboard">{children}</div>
      </main>
    </div>
  );
}

function SummaryMetric({
  detail,
  label,
  tone,
  value
}: {
  detail: string;
  label: string;
  tone?: Tone;
  value: string;
}): React.JSX.Element {
  return (
    <div className="mgmt-summary-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small className={tone === undefined ? undefined : `tone-${tone}`}>
        {detail}
      </small>
    </div>
  );
}

function StatusReason({
  label,
  reason,
  tone,
  value
}: {
  label: string;
  reason: string;
  tone: Tone;
  value: string;
}): React.JSX.Element {
  return (
    <div className="mgmt-status-reason">
      <span>{label}</span>
      <Status tone={tone}>{value}</Status>
      <small>{reason}</small>
    </div>
  );
}

function LineupMiniCard({
  affected,
  lineup
}: {
  affected?: boolean;
  lineup: Lineup;
}): React.JSX.Element {
  return (
    <article className={`mgmt-lineup-mini${affected ? " is-affected" : ""}`}>
      <header>
        <strong>{lineup.name}</strong>
        <span>{lineup.usage}% use</span>
      </header>
      <div className="mgmt-avatar-stack" aria-label={lineup.players.join(", ")}>
        {lineup.players.map((name) => {
          const player = playerByName(name);
          return (
            <CharacterAvatar
              appearance={player.appearance}
              badge={player.number}
              identityKey={player.id}
              key={player.id}
              name={player.name}
              size="row"
            />
          );
        })}
      </div>
      <footer>
        <span>Net {lineup.net}</span>
        <span>Chem {lineup.chemistry}</span>
        <span>{lineup.sample}</span>
      </footer>
    </article>
  );
}

function SelectedRotationInspector({
  minutes,
  selectedId
}: {
  minutes: Record<string, number>;
  selectedId: string;
}): React.JSX.Element {
  const player = playerById(selectedId);
  const management = playerManagement[player.id]!;
  const baseline = Number(initialRotationMinutes[player.id] ?? 0);
  const delta = minutes[player.id]! - baseline;
  const affected = lineups
    .filter((lineup) => lineup.players.includes(player.name))
    .slice(0, 3);
  return (
    <aside className="mgmt-inspector mgmt-rotation-inspector">
      <header className="mgmt-inspector__identity">
        <CharacterAvatar
          appearance={player.appearance}
          badge={player.number}
          identityKey={player.id}
          label={`${player.name} portrait`}
          name={player.name}
          size="profile"
        />
        <div>
          <span className="mgmt-kicker">Selected player</span>
          <h2>{player.name}</h2>
          <p>
            {player.position} · {player.classYear} · {player.archetype}
          </p>
        </div>
        <div className="mgmt-major-number">
          <strong>{minutes[player.id]}</strong>
          <span>MIN</span>
          <small className={delta === 0 ? "" : "tone-warning"}>
            {delta === 0 ? "unchanged" : `${delta > 0 ? "+" : ""}${delta}`}
          </small>
        </div>
      </header>
      <section className="mgmt-consequence">
        <header>
          <span>Immediate consequence</span>
          <Status tone={delta === 0 ? "info" : "warning"}>
            {delta === 0 ? "Current plan" : "Pending change"}
          </Status>
        </header>
        <p>
          {delta === 0
            ? "This plan keeps Cole as the primary creator and protects the closing lineup."
            : `${Math.abs(delta)} minute${
                Math.abs(delta) === 1 ? "" : "s"
              } ${delta > 0 ? "move from Andrés Reyes to Cole" : "move from Cole to Andrés Reyes"}. The team total remains balanced.`}
        </p>
        <div className="mgmt-position-split">
          <span>
            <i style={{ width: "82%" }} />
            PG · {Math.round(minutes[player.id]! * 0.82)}m
          </span>
          <span>
            <i style={{ width: "18%" }} />
            SG · {Math.round(minutes[player.id]! * 0.18)}m
          </span>
        </div>
      </section>
      <div className="mgmt-consequence-grid">
        <StatusReason
          label="Fatigue"
          reason={
            minutes[player.id]! > 35
              ? "Long closing run raises late-game load"
              : "Rest window preserved at 14:00"
          }
          tone={minutes[player.id]! > 35 ? "warning" : management.fatigueTone}
          value={minutes[player.id]! > 35 ? "Elevated" : management.fatigue}
        />
        <StatusReason
          label="Role satisfaction"
          reason="Primary creator promise is being met"
          tone={management.roleTone}
          value={management.roleSatisfaction}
        />
        <StatusReason
          label="Chemistry"
          reason="Best connection: Okafor · 24 shared min"
          tone="success"
          value={`${management.chemistry} · +1`}
        />
      </div>
      <section className="mgmt-affected-lineups">
        <header>
          <strong>Affected lineups</strong>
          <button type="button">View all relationships</button>
        </header>
        {affected.map((lineup) => (
          <LineupMiniCard affected key={lineup.id} lineup={lineup} />
        ))}
      </section>
    </aside>
  );
}

function RotationAllocation(): React.JSX.Element {
  const [selectedId, setSelectedId] = useState("marcus-cole");
  const [minutes, setMinutes] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      Object.entries(initialRotationMinutes).map(([id, value]) => [
        id,
        Number(value)
      ])
    )
  );
  const total = Object.values(minutes).reduce((sum, value) => sum + value, 0);

  function setPlayerMinutes(playerId: string, next: number) {
    const player = playerById(playerId);
    const safe = Math.max(0, Math.min(player.maxMinutes, next));
    const previous = minutes[playerId] ?? 0;
    const change = safe - previous;
    const donorId =
      playerId === "andres-reyes" ? "marcus-cole" : "andres-reyes";
    const donorValue = minutes[donorId] ?? 0;
    const balancedDonor = Math.max(0, Math.min(40, donorValue - change));
    setMinutes({
      ...minutes,
      [donorId]: balancedDonor,
      [playerId]: safe
    });
  }

  const activePlayers = roster.filter(
    (player) => player.availability !== "ineligible"
  );
  return (
    <div className="mgmt-rotation-a">
      <section className="mgmt-decision-surface">
        <div className="mgmt-summary-strip">
          <SummaryMetric
            detail="regulation requirement met"
            label="Team minutes"
            tone="success"
            value={`${total} / 200`}
          />
          <SummaryMetric
            detail="PG 40 · SG 40"
            label="Guard coverage"
            tone="success"
            value="80 min"
          />
          <SummaryMetric
            detail="SF 40 · PF 40"
            label="Wing / forward"
            tone="success"
            value="80 min"
          />
          <SummaryMetric
            detail="Okafor 30 · Shaw 10"
            label="Center coverage"
            tone="success"
            value="40 min"
          />
          <SummaryMetric
            detail="Benton contact cap"
            label="Rotation health"
            tone="warning"
            value="1 limit"
          />
        </div>
        <div className="mgmt-allocation-toolbar">
          <div>
            <strong>Projected regulation rotation</strong>
            <span>Auto-balance takes minutes from Andrés Reyes</span>
          </div>
          <button type="button">Position coverage</button>
          <button type="button">Shared-minutes matrix</button>
          <button
            aria-pressed="true"
            className="mgmt-toggle is-active"
            type="button"
          >
            <i aria-hidden="true">✓</i>
            Auto-balance
          </button>
        </div>
        <div className="mgmt-allocation-table" role="table">
          <div className="mgmt-allocation-head" role="row">
            <span>Player</span>
            <span>Role</span>
            <span>Minutes</span>
            <span>Allocation</span>
            <span>Position split</span>
            <span>Projection</span>
          </div>
          {activePlayers.map((player, index) => {
            const management = playerManagement[player.id]!;
            const value = minutes[player.id] ?? 0;
            const isSelected = player.id === selectedId;
            return (
              <div
                className={`mgmt-allocation-row${
                  isSelected ? " is-selected" : ""
                }`}
                key={player.id}
                role="row"
              >
                <span role="cell">
                  <button
                    className="mgmt-player-select"
                    onClick={() => setSelectedId(player.id)}
                    type="button"
                  >
                    <CompactPlayer id={player.id} />
                  </button>
                </span>
                <span className="mgmt-role-cell" role="cell">
                  <strong>{index < 5 ? "Starter" : player.role}</strong>
                  <small>{management.roleSatisfaction}</small>
                </span>
                <span className="mgmt-stepper" role="cell">
                  <button
                    aria-label={`Reduce ${player.name} minutes`}
                    onClick={() => setPlayerMinutes(player.id, value - 1)}
                    type="button"
                  >
                    −
                  </button>
                  <input
                    aria-label={`${player.name} minutes`}
                    max={player.maxMinutes}
                    min={0}
                    onChange={(event) =>
                      setPlayerMinutes(player.id, Number(event.target.value))
                    }
                    type="number"
                    value={value}
                  />
                  <button
                    aria-label={`Increase ${player.name} minutes`}
                    onClick={() => setPlayerMinutes(player.id, value + 1)}
                    type="button"
                  >
                    +
                  </button>
                </span>
                <span className="mgmt-allocation-bar" role="cell">
                  <i style={{ width: `${(value / 40) * 100}%` }} />
                  <b
                    className={
                      player.id === "tariq-benton" ? "is-limit" : undefined
                    }
                    style={{
                      left: `${(player.maxMinutes / 40) * 100}%`
                    }}
                  />
                </span>
                <span className="mgmt-split-cell" role="cell">
                  {player.position === "PG"
                    ? "PG 28 · SG 6"
                    : player.position === "C"
                      ? `C ${value}`
                      : `${player.position} ${Math.max(8, value - 6)} · ${
                          player.position === "PF" ? "C" : "W"
                        } ${Math.min(6, value)}`}
                </span>
                <span className="mgmt-projection-cell" role="cell">
                  <Status tone={management.fatigueTone}>
                    {management.fatigue}
                  </Status>
                  <small>Chem {management.chemistry}</small>
                </span>
              </div>
            );
          })}
        </div>
        <footer className="mgmt-allocation-footer">
          <span>
            <strong>Unavailable</strong> · Luca Wynn (redshirt), Owen Hart
            (academic hold)
          </span>
          <span>
            <strong>Top lineup</strong> · Starting five · 34% usage · +14.9 net
          </span>
          <strong className={total === 200 ? "tone-success" : "tone-danger"}>
            {total === 200
              ? "✓ Rotation balances to 200"
              : `${200 - total} minutes remaining`}
          </strong>
        </footer>
      </section>
      <SelectedRotationInspector minutes={minutes} selectedId={selectedId} />
    </div>
  );
}

const timelineRows = [
  {
    position: "PG",
    blocks: [
      ["Marcus Cole", 0, 34],
      ["Darius Morris", 34, 16],
      ["Marcus Cole", 50, 50]
    ]
  },
  {
    position: "SG",
    blocks: [
      ["Andrés Reyes", 0, 30],
      ["Tariq Benton", 30, 35],
      ["Andrés Reyes", 65, 35]
    ]
  },
  {
    position: "SF",
    blocks: [
      ["Tariq Benton", 0, 35],
      ["Eli Kline", 35, 30],
      ["Tariq Benton", 65, 35]
    ]
  },
  {
    position: "PF",
    blocks: [
      ["Noah Ford", 0, 43],
      ["Eli Kline", 43, 25],
      ["Noah Ford", 68, 32]
    ]
  },
  {
    position: "C",
    blocks: [
      ["Jalen Okafor", 0, 38],
      ["Caleb Shaw", 38, 24],
      ["Jalen Okafor", 62, 38]
    ]
  }
] as const;

const resetTimelineRows = [
  {
    position: "PG",
    blocks: [
      ["Marcus Cole", 0, 35],
      ["Darius Morris", 35, 30],
      ["Marcus Cole", 65, 35]
    ]
  },
  {
    position: "SG",
    blocks: [
      ["Andrés Reyes", 0, 30],
      ["Tariq Benton", 30, 17.5],
      ["Marcus Cole", 47.5, 15],
      ["Andrés Reyes", 62.5, 37.5]
    ]
  },
  {
    position: "SF",
    blocks: [
      ["Tariq Benton", 0, 30],
      ["Eli Kline", 30, 17.5],
      ["Tariq Benton", 47.5, 22.5],
      ["Darius Morris", 70, 15],
      ["Eli Kline", 85, 15]
    ]
  },
  {
    position: "PF",
    blocks: [
      ["Noah Ford", 0, 32.5],
      ["Caleb Shaw", 32.5, 15],
      ["Eli Kline", 47.5, 22.5],
      ["Noah Ford", 70, 30]
    ]
  },
  {
    position: "C",
    blocks: [
      ["Jalen Okafor", 0, 25],
      ["Caleb Shaw", 25, 7.5],
      ["Jalen Okafor", 32.5, 15],
      ["Caleb Shaw", 47.5, 17.5],
      ["Jalen Okafor", 65, 35]
    ]
  }
] as const;

function RotationTimeline(): React.JSX.Element {
  const [selectedName, setSelectedName] = useState("Marcus Cole");
  const selected = playerByName(selectedName);
  const management = playerManagement[selected.id]!;
  const timelineMinutes: Record<string, number> = {
    "marcus-cole": 34,
    "tariq-benton": 28,
    "jalen-okafor": 30,
    "andres-reyes": 27,
    "noah-ford": 25,
    "eli-kline": 22,
    "darius-morris": 18,
    "caleb-shaw": 16
  };
  return (
    <div className="mgmt-rotation-b">
      <section className="mgmt-timeline-surface">
        <div className="mgmt-summary-strip">
          <SummaryMetric
            detail="5 positions × 40 minutes"
            label="Timeline coverage"
            tone="success"
            value="200 / 200"
          />
          <SummaryMetric
            detail="Marcus · Reyes · Benton"
            label="Closing creators"
            tone="success"
            value="3"
          />
          <SummaryMetric
            detail="14:00 and 28:00 marks"
            label="Substitution windows"
            value="6"
          />
          <SummaryMetric
            detail="Benton · contact restriction"
            label="Fatigue / limits"
            tone="warning"
            value="1 warning"
          />
        </div>
        <div className="mgmt-timeline-toolbar">
          <div>
            <strong>Typical competitive game</strong>
            <span>Drag blocks to move · resize edges to change stints</span>
          </div>
          <button className="is-active" type="button">
            Timeline
          </button>
          <button type="button">By lineup</button>
          <button type="button">Coverage</button>
          <button
            aria-label="Timeline resolution: 2-minute steps"
            type="button"
          >
            2-minute steps ▾
          </button>
        </div>
        <div className="mgmt-timeline">
          <div className="mgmt-timeline-axis">
            <span />
            {[0, 8, 16, 24, 32, 40].map((value) => (
              <span key={value}>{value}:00</span>
            ))}
          </div>
          {timelineRows.map((row) => (
            <div className="mgmt-timeline-row" key={row.position}>
              <strong>{row.position}</strong>
              <div className="mgmt-track">
                {row.blocks.map(([name, left, width], blockIndex) => {
                  const player = playerByName(name);
                  return (
                    <button
                      className={
                        name === selectedName
                          ? "mgmt-stint is-selected"
                          : "mgmt-stint"
                      }
                      key={`${row.position}-${name}-${blockIndex}`}
                      onClick={() => setSelectedName(name)}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      type="button"
                    >
                      <CharacterAvatar
                        appearance={player.appearance}
                        badge={player.number}
                        identityKey={player.id}
                        name={player.name}
                        size="row"
                      />
                      <span>{name.split(" ").at(-1)}</span>
                      {width > 30 ? (
                        <small>{Math.round(width * 0.4)}m</small>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="mgmt-lineup-change-strip">
            <strong>LINEUPS</strong>
            <span style={{ width: "34%" }}>Starting five · 14m</span>
            <span style={{ width: "16%" }}>Bench bridge · 6m</span>
            <span style={{ width: "20%" }}>Balanced · 8m</span>
            <span style={{ width: "18%" }}>Defense · 7m</span>
            <span style={{ width: "12%" }}>Closing · 5m</span>
          </div>
        </div>
        <section className="mgmt-timeline-summary">
          <header>
            <strong>Projected player minutes</strong>
            <span>
              Derived from the stint schedule · click a player to trace
            </span>
          </header>
          <div>
            {Object.entries(timelineMinutes).map(([id, value]) => {
              const player = playerById(id);
              const playerStatus = playerManagement[id]!;
              return (
                <button
                  className={id === selected.id ? "is-selected" : undefined}
                  key={id}
                  onClick={() => setSelectedName(player.name)}
                  type="button"
                >
                  <span>{player.name.split(" ").at(-1)}</span>
                  <strong>{value}</strong>
                  <small>{playerStatus.fatigue}</small>
                </button>
              );
            })}
          </div>
        </section>
      </section>
      <aside className="mgmt-inspector mgmt-timeline-inspector">
        <header className="mgmt-inspector__identity">
          <CharacterAvatar
            appearance={selected.appearance}
            badge={selected.number}
            identityKey={selected.id}
            name={selected.name}
            size="profile"
          />
          <div>
            <span className="mgmt-kicker">Trace on timeline</span>
            <h2>{selected.name}</h2>
            <p>{selected.role}</p>
          </div>
        </header>
        <div className="mgmt-stint-summary">
          <strong>{timelineMinutes[selected.id] ?? 0} projected min</strong>
          <span>2 stints · closes both halves</span>
        </div>
        <section className="mgmt-rest-diagram">
          <header>
            <strong>Work / rest pattern</strong>
            <span>Typical game</span>
          </header>
          <div>
            <i style={{ width: "34%" }}>14m work</i>
            <b style={{ width: "16%" }}>6m rest</b>
            <i style={{ width: "50%" }}>20m work</i>
          </div>
          <small>Longest continuous stint · 11:30 in second half</small>
        </section>
        <div className="mgmt-consequence-grid">
          <StatusReason
            label="Fatigue"
            reason="Closing efficiency projects −1.8 after 10-minute runs"
            tone="warning"
            value="Elevated late"
          />
          <StatusReason
            label="Role"
            reason="Starts, closes, and owns primary creation"
            tone={management.roleTone}
            value={management.roleSatisfaction}
          />
          <StatusReason
            label="Chemistry"
            reason="24 shared minutes with Okafor · best pairing"
            tone="success"
            value={`${management.chemistry} · +1`}
          />
        </div>
        <section className="mgmt-timeline-alert">
          <span>Suggested adjustment</span>
          <strong>Move the second-half rest 2:00 later</strong>
          <p>
            Preserves the closing lineup while avoiding an 11:30 continuous
            stint.
          </p>
          <button type="button">Preview suggestion</button>
        </section>
      </aside>
    </div>
  );
}

function RotationTimelineReset(): React.JSX.Element {
  const [selectedName, setSelectedName] = useState("Marcus Cole");
  const selected = playerByName(selectedName);
  const selectedManagement = playerManagement[selected.id]!;
  const timelineMinutes: Record<string, number> = {
    "marcus-cole": 34,
    "tariq-benton": 28,
    "jalen-okafor": 30,
    "andres-reyes": 27,
    "noah-ford": 25,
    "eli-kline": 22,
    "darius-morris": 18,
    "caleb-shaw": 16
  };
  const rotationRows = [
    ["marcus-cole", "Lead guard", "PG 28 · SG 6", "Yes"],
    ["tariq-benton", "Two-way wing", "SG 7 · SF 21", "Yes"],
    ["jalen-okafor", "Rim anchor", "C 30", "Yes"],
    ["andres-reyes", "Combo creator", "SG 27", "Yes"],
    ["noah-ford", "Connector", "PF 25", "Yes"],
    ["eli-kline", "Sixth man", "SF 13 · PF 9", "No"],
    ["darius-morris", "Reserve guard", "PG 12 · SF 6", "No"],
    ["caleb-shaw", "Reserve big", "PF 6 · C 10", "No"]
  ] as const;
  const selectedStints = resetTimelineRows.flatMap((row) =>
    row.blocks
      .filter(([name]) => name === selectedName)
      .map(([, left, width]) => ({
        duration: Math.round(width * 0.4),
        end: Math.round((left + width) * 0.4),
        position: row.position,
        start: Math.round(left * 0.4)
      }))
  );
  const longestStint = Math.max(
    ...selectedStints.map(({ duration }) => duration),
    0
  );
  const closes = selectedStints.some(({ end }) => end === 40);

  return (
    <div className="fcd-rotation">
      <section className="fcd-rotation__workspace">
        <header className="fcd-rotation__controlbar">
          <div>
            <strong>Typical competitive game</strong>
            <span>North Harbor rotation plan · regulation</span>
          </div>
          <dl>
            <div>
              <dt>Allocated</dt>
              <dd className="is-positive">200 / 200</dd>
            </div>
            <div>
              <dt>Rotation</dt>
              <dd>8 players</dd>
            </div>
            <div>
              <dt>Sub windows</dt>
              <dd>9</dd>
            </div>
            <div>
              <dt>Limits</dt>
              <dd className="is-warning">1</dd>
            </div>
          </dl>
          <nav aria-label="Rotation views">
            <button aria-current="page" type="button">
              Timeline
            </button>
            <button type="button">Lineups</button>
            <button type="button">Coverage</button>
          </nav>
        </header>

        <section className="fcd-timeline" aria-label="Forty-minute rotation">
          <header className="fcd-timeline__axis">
            <span>POS</span>
            {[0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40].map((minute) => (
              <span key={minute}>{minute}</span>
            ))}
          </header>
          {resetTimelineRows.map((row) => (
            <div className="fcd-timeline__row" key={row.position}>
              <strong>{row.position}</strong>
              <div className="fcd-timeline__track">
                {row.blocks.map(([name, left, width], blockIndex) => {
                  const player = playerByName(name);
                  const duration = Math.round(width * 0.4);
                  const start = Math.round(left * 0.4);
                  return (
                    <button
                      aria-label={`${name}, ${row.position}, ${start}:00 to ${start + duration}:00`}
                      className={
                        name === selectedName ? "is-selected" : undefined
                      }
                      key={`${row.position}-${name}-${blockIndex}`}
                      onClick={() => setSelectedName(name)}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      type="button"
                    >
                      <span>{player.name.split(" ").at(-1)}</span>
                      <small>{duration}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="fcd-timeline__lineups">
            <strong>LINEUP</strong>
            <div>
              <span style={{ width: "25%" }}>Starting five</span>
              <span style={{ width: "10%" }}>Early rotation</span>
              <span style={{ width: "12.5%" }}>Bench bridge</span>
              <span style={{ width: "17.5%" }}>Balanced</span>
              <span style={{ width: "20%" }}>Defense</span>
              <span className="is-closing" style={{ width: "15%" }}>
                Closing
              </span>
            </div>
          </div>
        </section>

        <section className="fcd-minute-ledger">
          <header>
            <strong>Projected player minutes</strong>
            <span>Derived from the timeline · select a row to trace</span>
          </header>
          <div className="fcd-minute-ledger__head" role="row">
            <span>Player</span>
            <span>Role</span>
            <span>Min</span>
            <span>Position use</span>
            <span>Longest stint</span>
            <span>Closes</span>
            <span>Fatigue</span>
            <span>Chem</span>
          </div>
          <div className="fcd-minute-ledger__body" role="table">
            {rotationRows.map(([id, role, positionUse, rowCloses]) => {
              const player = playerById(id);
              const status = playerManagement[id]!;
              const isSelected = player.name === selectedName;
              const playerStints = resetTimelineRows.flatMap((timelineRow) =>
                timelineRow.blocks
                  .filter(([name]) => name === player.name)
                  .map(([, , width]) => Math.round(width * 0.4))
              );
              return (
                <button
                  aria-pressed={isSelected}
                  className={isSelected ? "is-selected" : undefined}
                  key={id}
                  onClick={() => setSelectedName(player.name)}
                  role="row"
                  type="button"
                >
                  <span role="cell">
                    <b>{player.number}</b>
                    <strong>{player.name}</strong>
                    <small>
                      {player.position} · {player.classYear}
                    </small>
                  </span>
                  <span role="cell">{role}</span>
                  <strong role="cell">{timelineMinutes[id]}</strong>
                  <span role="cell">{positionUse}</span>
                  <span role="cell">{Math.max(...playerStints, 0)} min</span>
                  <span role="cell">{rowCloses}</span>
                  <span
                    className={
                      status.fatigueTone === "warning"
                        ? "is-warning"
                        : "is-positive"
                    }
                    role="cell"
                  >
                    {status.fatigue}
                  </span>
                  <span role="cell">{status.chemistry}</span>
                </button>
              );
            })}
          </div>
        </section>
      </section>

      <aside className="fcd-rotation__trace">
        <header>
          <CharacterAvatar
            appearance={selected.appearance}
            badge={selected.number}
            identityKey={selected.id}
            name={selected.name}
            size="profile"
          />
          <div>
            <span>Selected player</span>
            <h2>{selected.name}</h2>
            <p>
              {selected.position} · {selected.classYear} · {selected.overall}{" "}
              OVR
            </p>
          </div>
          <strong>
            {timelineMinutes[selected.id] ?? 0}
            <small>MIN</small>
          </strong>
        </header>

        <section>
          <h3>Typical game pattern</h3>
          <dl className="fcd-trace-stats">
            <div>
              <dt>Stints</dt>
              <dd>{selectedStints.length}</dd>
            </div>
            <div>
              <dt>Longest</dt>
              <dd>{longestStint}:00</dd>
            </div>
            <div>
              <dt>Closes</dt>
              <dd>{closes ? "Yes" : "No"}</dd>
            </div>
          </dl>
          <table>
            <thead>
              <tr>
                <th>Position</th>
                <th>On</th>
                <th>Off</th>
                <th>Min</th>
              </tr>
            </thead>
            <tbody>
              {selectedStints.map((stint, index) => (
                <tr key={`${stint.position}-${stint.start}-${index}`}>
                  <td>{stint.position}</td>
                  <td>{stint.start}:00</td>
                  <td>{stint.end}:00</td>
                  <td>{stint.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section>
          <h3>Rotation evaluation</h3>
          <dl className="fcd-evaluation-list">
            <div>
              <dt>Fatigue</dt>
              <dd
                className={
                  selectedManagement.fatigueTone === "warning"
                    ? "is-warning"
                    : "is-positive"
                }
              >
                {selectedManagement.fatigue}
              </dd>
              <small>
                {longestStint > 14
                  ? "Late-game efficiency falls after extended runs."
                  : "Current rest windows protect closing efficiency."}
              </small>
            </div>
            <div>
              <dt>Role satisfaction</dt>
              <dd className="is-positive">
                {selectedManagement.roleSatisfaction}
              </dd>
              <small>Current usage matches the promised rotation role.</small>
            </div>
            <div>
              <dt>Chemistry</dt>
              <dd>{selectedManagement.chemistry}</dd>
              <small>Best pairing: Jalen Okafor · 24 shared minutes.</small>
            </div>
          </dl>
        </section>

        <section className="fcd-trace-action">
          <span>Recommended adjustment</span>
          <h3>
            {selectedName === "Marcus Cole"
              ? "Move the second-half rest two minutes later."
              : `Review ${selected.name.split(" ").at(-1)}'s longest stint.`}
          </h3>
          <p>
            Preserves the closing group while reducing the longest continuous
            workload.
          </p>
          <button type="button">Preview change</button>
        </section>
      </aside>
    </div>
  );
}

function RotationLineupFirst(): React.JSX.Element {
  const [selectedLineupId, setSelectedLineupId] = useState("starters");
  const selectedLineup =
    lineups.find((lineup) => lineup.id === selectedLineupId) ?? lineups[0]!;
  const projectedMinutes = [
    ["marcus-cole", 34],
    ["tariq-benton", 28],
    ["jalen-okafor", 30],
    ["andres-reyes", 27],
    ["noah-ford", 25],
    ["eli-kline", 22],
    ["darius-morris", 18],
    ["caleb-shaw", 16]
  ] as const;
  return (
    <div className="mgmt-rotation-c">
      <section className="mgmt-lineup-builder">
        <div className="mgmt-summary-strip">
          <SummaryMetric
            detail="derived from 6 lineup groups"
            label="Team minutes"
            tone="success"
            value="200 / 200"
          />
          <SummaryMetric
            detail="Starters + first bench unit"
            label="Primary usage"
            value="54%"
          />
          <SummaryMetric
            detail="weighted lineup projection"
            label="Team net rating"
            tone="success"
            value="+10.8"
          />
          <SummaryMetric
            detail="small lineup has no true center"
            label="Coverage flags"
            tone="warning"
            value="1"
          />
        </div>
        <div className="mgmt-lineup-toolbar">
          <div>
            <strong>Situation lineups</strong>
            <span>Usage creates player minutes · 100% allocated</span>
          </div>
          <button type="button">+ Add lineup</button>
          <button type="button">Auto-resolve conflict</button>
          <button type="button">Relationship matrix</button>
        </div>
        <div className="mgmt-lineup-card-grid">
          {lineups.map((lineup) => (
            <button
              className={`mgmt-lineup-card${
                lineup.id === selectedLineupId ? " is-selected" : ""
              }`}
              key={lineup.id}
              onClick={() => setSelectedLineupId(lineup.id)}
              type="button"
            >
              <header>
                <span>
                  <strong>{lineup.name}</strong>
                  <small>{lineup.purpose}</small>
                </span>
                <span className="mgmt-usage-stepper">
                  <i>−</i>
                  <strong>{lineup.usage}%</strong>
                  <i>+</i>
                </span>
              </header>
              <div className="mgmt-lineup-five">
                {lineup.players.map((name, index) => {
                  const player = playerByName(name);
                  return (
                    <span key={name}>
                      <CharacterAvatar
                        appearance={player.appearance}
                        badge={player.number}
                        identityKey={player.id}
                        name={player.name}
                        size="row"
                      />
                      <small>{["PG", "SG", "SF", "PF", "C"][index]}</small>
                      <strong>{player.name.split(" ").at(-1)}</strong>
                    </span>
                  );
                })}
              </div>
              <div className="mgmt-lineup-ratings">
                <span>
                  <small>OFF</small>
                  <strong>{lineup.offense}</strong>
                </span>
                <span>
                  <small>DEF</small>
                  <strong>{lineup.defense}</strong>
                </span>
                <span>
                  <small>NET</small>
                  <strong>{lineup.net}</strong>
                </span>
                <span>
                  <small>CHEM</small>
                  <strong>{lineup.chemistry}</strong>
                </span>
                <span>
                  <small>SAMPLE</small>
                  <strong>{lineup.sample}</strong>
                </span>
              </div>
              <footer>
                <span className="tone-success">+ {lineup.strength}</span>
                <span className="tone-warning">△ {lineup.weakness}</span>
              </footer>
            </button>
          ))}
        </div>
      </section>
      <aside className="mgmt-inspector mgmt-derived-minutes">
        <header>
          <span className="mgmt-kicker">Selected lineup</span>
          <h2>{selectedLineup.name}</h2>
          <p>{selectedLineup.purpose}</p>
        </header>
        <section className="mgmt-selected-lineup-impact">
          <strong>{selectedLineup.usage}% expected usage</strong>
          <span>
            {Math.round(selectedLineup.usage * 0.4)} minutes together ·{" "}
            {selectedLineup.sample}
          </span>
          <p>
            {selectedLineup.strength}. Watch{" "}
            {selectedLineup.weakness.toLowerCase()}.
          </p>
        </section>
        <section className="mgmt-derived-list">
          <header>
            <strong>Derived player minutes</strong>
            <span>Fine-tune after lineup allocation</span>
          </header>
          {projectedMinutes.map(([id, value], index) => {
            const player = playerById(id);
            const management = playerManagement[id]!;
            return (
              <div key={id}>
                <span>
                  <strong>{player.name}</strong>
                  <small>{index < 5 ? "Starter" : player.role}</small>
                </span>
                <i>
                  <b style={{ width: `${(value / 40) * 100}%` }} />
                </i>
                <strong>{value}</strong>
                <Status tone={management.roleTone}>
                  {management.roleSatisfaction === "Thriving"
                    ? "Happy"
                    : management.roleSatisfaction}
                </Status>
              </div>
            );
          })}
        </section>
        <div className="mgmt-derived-footer">
          <div>
            <span>Fatigue projection</span>
            <strong>7 managed · 1 elevated</strong>
          </div>
          <div>
            <span>Chemistry change</span>
            <strong className="tone-success">Team +2</strong>
          </div>
          <div>
            <span>Position coverage</span>
            <strong className="tone-warning">Small unit: no C</strong>
          </div>
        </div>
        <button className="mgmt-wide-action" type="button">
          Fine-tune individual minutes
        </button>
      </aside>
    </div>
  );
}

function PlayerInspector({
  id,
  rosterContext = true
}: {
  id: string;
  rosterContext?: boolean;
}): React.JSX.Element {
  const player = playerById(id);
  const management = playerManagement[id]!;
  return (
    <aside className="mgmt-inspector mgmt-player-inspector">
      <header className="mgmt-player-hero">
        <CharacterAvatar
          appearance={player.appearance}
          badge={player.number}
          identityKey={player.id}
          label={`${player.name} portrait`}
          name={player.name}
          size="hero"
        />
        <div>
          <span className="mgmt-kicker">Selected player</span>
          <h2>{player.name}</h2>
          <p>
            {player.position} · {player.classYear} · {player.height}
          </p>
          <span>{player.archetype}</span>
        </div>
        <div className="mgmt-overall-badge">
          <strong>{player.overall}</strong>
          <span>OVR</span>
        </div>
      </header>
      <p className="mgmt-player-summary">
        Starting point guard and primary creator. Excellent relationship with
        the coaching staff. Satisfied with his role, but rising draft stock
        makes returning less certain.
      </p>
      <div className="mgmt-primary-stat-line">
        {management.primaryStats.map((stat) => {
          const [value, ...labelParts] = stat.split(" ");
          return (
            <span key={stat}>
              <strong>{value}</strong>
              <small>{labelParts.join(" ")}</small>
            </span>
          );
        })}
      </div>
      <div className="mgmt-inspector-statuses">
        <StatusReason
          label="Morale"
          reason="Winning and staff trust"
          tone={management.moraleTone}
          value={management.morale}
        />
        <StatusReason
          label="Role satisfaction"
          reason="Starts, closes, leads usage"
          tone={management.roleTone}
          value={management.roleSatisfaction}
        />
        <StatusReason
          label="Chemistry"
          reason="Okafor pairing leads team"
          tone="success"
          value={`${management.chemistry} · excellent`}
        />
      </div>
      <dl className="mgmt-player-facts">
        <div>
          <dt>Development</dt>
          <dd>{management.development}</dd>
        </div>
        <div>
          <dt>NIL status</dt>
          <dd>{management.nil}</dd>
        </div>
        <div>
          <dt>Draft outlook</dt>
          <dd>{management.draft}</dd>
        </div>
        <div>
          <dt>Transfer risk</dt>
          <dd>{management.transfer}</dd>
        </div>
      </dl>
      {rosterContext ? (
        <section className="mgmt-coach-action">
          <span>Coach consideration</span>
          <strong>Discuss draft evaluation after the Lakehurst game.</strong>
          <p>
            A conversation now improves trust without changing his decision.
          </p>
        </section>
      ) : null}
      <div className="mgmt-inspector-actions">
        <button type="button">Change role</button>
        <button className="mgmt-primary-action" type="button">
          Open full profile
        </button>
      </div>
    </aside>
  );
}

const rosterGroups = [
  {
    label: "Starters",
    detail: "5 players · 144 min",
    ids: [
      "marcus-cole",
      "tariq-benton",
      "andres-reyes",
      "noah-ford",
      "jalen-okafor"
    ]
  },
  {
    label: "Rotation",
    detail: "3 players · 56 min",
    ids: ["eli-kline", "darius-morris", "caleb-shaw"]
  },
  {
    label: "Unavailable / redshirt",
    detail: "2 players · 0 min",
    ids: ["luca-wynn", "owen-hart"]
  }
] as const;

function RosterLedger(): React.JSX.Element {
  const [selectedId, setSelectedId] = useState("marcus-cole");
  return (
    <div className="mgmt-roster-a">
      <section className="mgmt-roster-ledger">
        <div className="mgmt-team-pulse">
          <div>
            <span>Rotation quality</span>
            <strong>A−</strong>
            <small>Top 22 nationally</small>
          </div>
          <div>
            <span>Position balance</span>
            <strong>Good</strong>
            <small className="tone-warning">Wing depth thin next year</small>
          </div>
          <div>
            <span>Class balance</span>
            <strong>4 · 3 · 2 · 1</strong>
            <small>SR / JR / SO / FR</small>
          </div>
          <div>
            <span>Team chemistry</span>
            <strong>84</strong>
            <small className="tone-success">+3 since December</small>
          </div>
          <div>
            <span>Open decisions</span>
            <strong>3</strong>
            <small className="tone-warning">Role · NIL · academics</small>
          </div>
        </div>
        <div className="mgmt-roster-toolbar">
          <div>
            <button className="is-active" type="button">
              Hierarchy
            </button>
            <button type="button">All players</button>
            <button type="button">Contracts</button>
          </div>
          <label>
            <span>Filter roster</span>
            <input placeholder="Name, role, status…" />
          </label>
          <button type="button">Columns</button>
          <button type="button">Sort: Role tier</button>
        </div>
        <div className="mgmt-roster-table">
          <div className="mgmt-roster-head">
            <span>Player</span>
            <span>Current role</span>
            <span>Min</span>
            <span>Production</span>
            <span>Context status</span>
          </div>
          {rosterGroups.map((group) => (
            <section key={group.label}>
              <header>
                <strong>{group.label}</strong>
                <span>{group.detail}</span>
              </header>
              {group.ids.map((id) => {
                const player = playerById(id);
                const management = playerManagement[id]!;
                const minutes = initialRotationMinutes[id] ?? "0";
                const isSelected = id === selectedId;
                const contextStatus: readonly [string, Tone] =
                  id === "andres-reyes"
                    ? ["Role concern", "warning"]
                    : id === "darius-morris"
                      ? ["Transfer risk ↑", "warning"]
                      : id === "owen-hart"
                        ? ["Academic hold", "danger"]
                        : id === "luca-wynn"
                          ? ["Redshirt", "info"]
                          : [management.morale, management.moraleTone];
                return (
                  <button
                    className={`mgmt-roster-row${
                      isSelected ? " is-selected" : ""
                    }`}
                    key={id}
                    onClick={() => setSelectedId(id)}
                    type="button"
                  >
                    <CompactPlayer id={id} />
                    <span>
                      <strong>{player.role}</strong>
                      <small>
                        {management.roleSatisfaction} · Chem{" "}
                        {management.chemistry}
                      </small>
                    </span>
                    <strong className="mgmt-roster-minutes">{minutes}</strong>
                    <span>
                      <strong>{management.primaryStats[0]}</strong>
                      <small>
                        {management.development} · {management.draft}
                      </small>
                    </span>
                    <Status tone={contextStatus[1]}>{contextStatus[0]}</Status>
                  </button>
                );
              })}
            </section>
          ))}
        </div>
        <footer className="mgmt-balance-footer">
          <div>
            <strong>Position balance</strong>
            {[
              ["PG", "2", 72],
              ["SG", "2", 68],
              ["W", "2", 54],
              ["PF", "2", 63],
              ["C", "2", 76]
            ].map(([position, count, width]) => (
              <span key={position}>
                <b>{position}</b>
                <i>
                  <em style={{ width: `${width}%` }} />
                </i>
                <small>{count}</small>
              </span>
            ))}
          </div>
          <div>
            <strong>Next-season class shape</strong>
            <span className="mgmt-class-blocks">
              <i style={{ width: "40%" }}>4 seniors</i>
              <i style={{ width: "30%" }}>3 juniors</i>
              <i style={{ width: "20%" }}>2 soph</i>
              <i style={{ width: "10%" }}>1 first-year</i>
            </span>
            <small>Recruiting need: primary guard + two-way wing</small>
          </div>
        </footer>
      </section>
      <PlayerInspector id={selectedId} />
    </div>
  );
}

const depthColumns = [
  {
    label: "Point guard",
    need: "Need: successor",
    ids: ["marcus-cole", "darius-morris"]
  },
  { label: "Off guard", need: "Stable", ids: ["andres-reyes", "owen-hart"] },
  {
    label: "Wing",
    need: "Need: 2027 depth",
    ids: ["tariq-benton", "eli-kline"]
  },
  {
    label: "Forward",
    need: "Succession watch",
    ids: ["noah-ford", "luca-wynn"]
  },
  { label: "Center", need: "Stable", ids: ["jalen-okafor", "caleb-shaw"] }
] as const;

function RosterDepthMap(): React.JSX.Element {
  const [selectedId, setSelectedId] = useState("marcus-cole");
  const selected = playerById(selectedId);
  const selectedManagement = playerManagement[selectedId]!;
  return (
    <div className="mgmt-roster-b">
      <section className="mgmt-depth-surface">
        <div className="mgmt-depth-summary">
          <span>
            <small>Roster shape</small>
            <strong>10 players · 8 active</strong>
          </span>
          <span>
            <small>Returning minutes</small>
            <strong>53%</strong>
          </span>
          <span>
            <small>Scholarships opening</small>
            <strong>4</strong>
          </span>
          <span>
            <small>2027 priorities</small>
            <strong>Lead guard · wing</strong>
          </span>
          <button type="button">Compare future roster</button>
        </div>
        <div className="mgmt-depth-board">
          {depthColumns.map((column) => (
            <section key={column.label}>
              <header>
                <span>
                  <strong>{column.label}</strong>
                  <small>{column.need}</small>
                </span>
                <b>{column.ids.length}</b>
              </header>
              <div>
                {column.ids.map((id, index) => {
                  const player = playerById(id);
                  const management = playerManagement[id]!;
                  const isSelected = selectedId === id;
                  return (
                    <button
                      className={`mgmt-depth-player${
                        isSelected ? " is-selected" : ""
                      }`}
                      key={id}
                      onClick={() => setSelectedId(id)}
                      type="button"
                    >
                      <span className="mgmt-depth-rank">{index + 1}</span>
                      <CharacterAvatar
                        appearance={player.appearance}
                        badge={player.number}
                        identityKey={player.id}
                        name={player.name}
                        size="card"
                      />
                      <span className="mgmt-depth-copy">
                        <strong>{player.name}</strong>
                        <small>
                          {player.classYear} · {player.overall} OVR
                        </small>
                        <em>{player.role}</em>
                      </span>
                      <span className="mgmt-depth-meta">
                        <strong>{initialRotationMinutes[id] ?? 0}</strong>
                        <small>MIN</small>
                        <Status tone={management.moraleTone}>
                          {id === "owen-hart"
                            ? "OUT"
                            : id === "luca-wynn"
                              ? "RS"
                              : management.morale}
                        </Status>
                      </span>
                    </button>
                  );
                })}
                <button className="mgmt-open-depth" type="button">
                  <span>+</span>
                  {column.need.includes("Need")
                    ? "Recruiting need"
                    : "Open slot"}
                </button>
              </div>
              <footer>
                {column.label === "Point guard"
                  ? "42% of minutes graduate"
                  : column.label === "Wing"
                    ? "Only 1 projected returner"
                    : "Coverage through 2028"}
              </footer>
            </section>
          ))}
        </div>
        <section className="mgmt-depth-player-brief">
          <header>
            <CharacterAvatar
              appearance={selected.appearance}
              badge={selected.number}
              identityKey={selected.id}
              name={selected.name}
              size="card"
            />
            <span>
              <small>Selected player</small>
              <strong>{selected.name}</strong>
              <em>
                {selected.position} · {selected.classYear} · {selected.role}
              </em>
            </span>
          </header>
          <p>
            Primary creator now; his likely departure leaves 34 minutes and the
            offense's highest-leverage role open next season.
          </p>
          <div>
            <StatusReason
              label="Morale"
              reason="Staff trust"
              tone={selectedManagement.moraleTone}
              value={selectedManagement.morale}
            />
            <StatusReason
              label="Development"
              reason="Passing +2 since November"
              tone="success"
              value={selectedManagement.development}
            />
            <StatusReason
              label="Retention"
              reason="Draft is the primary exit path"
              tone="warning"
              value={selectedManagement.draft}
            />
          </div>
          <button type="button">Open player</button>
          <button className="mgmt-primary-action" type="button">
            Plan successor
          </button>
        </section>
      </section>
      <aside className="mgmt-decision-queue">
        <header>
          <span>
            <small>Current attention</small>
            <h2>3 roster decisions</h2>
          </span>
          <Status tone="warning">Before advance</Status>
        </header>
        <article className="is-critical">
          <span>ROLE · ANDRÉS REYES</span>
          <strong>Wants more creator possessions</strong>
          <p>
            His starting title is intact, but Marcus owns 71% of late-clock
            creation.
          </p>
          <button type="button">Review role</button>
        </article>
        <article>
          <span>RETENTION · DARIUS MORRIS</span>
          <strong>Transfer risk moved to elevated</strong>
          <p>18 minutes is below his promised rotation band of 20–24.</p>
          <button type="button">Preview options</button>
        </article>
        <article>
          <span>ACADEMICS · OWEN HART</span>
          <strong>Still unavailable this week</strong>
          <p>Required study plan is 1 session short of reinstatement.</p>
          <button type="button">Open development</button>
        </article>
        <footer>
          <span>Next season risk</span>
          <strong>PG and wing depth become thin</strong>
          <small>Linked to recruiting class plan</small>
        </footer>
      </aside>
    </div>
  );
}

function RecruitInspector({
  recruit
}: {
  recruit: Recruit;
}): React.JSX.Element {
  return (
    <aside className="mgmt-inspector mgmt-recruit-inspector">
      <header className="mgmt-recruit-hero">
        <CharacterAvatar
          badge={String(recruit.rank)}
          identityKey={recruit.id}
          label={`${recruit.name} scouting portrait`}
          name={recruit.name}
          role="prospect"
          size="profile"
        />
        <div>
          <span className="mgmt-kicker">#{recruit.rank} national</span>
          <h2>{recruit.name}</h2>
          <p>
            {recruit.position} · {recruit.height} · {recruit.classYear}
          </p>
          <span>{recruit.archetype}</span>
        </div>
        <div className="mgmt-scout-range">
          <strong>{recruit.rating}</strong>
          <span>SCOUTED OVR</span>
          <small>82% confidence</small>
        </div>
      </header>
      <p className="mgmt-recruit-summary">
        Dynamic lead guard with immediate paint pressure and advanced passing.
        Jumper consistency is the main uncertainty; the high end is a
        conference-level primary creator.
      </p>
      <div className="mgmt-scout-tags">
        <Status tone="success">+ Burst / creation</Status>
        <Status tone="success">+ Live-dribble passing</Status>
        <Status tone="warning">△ Pull-up shooting</Status>
      </div>
      <section className="mgmt-race">
        <header>
          <strong>School race</strong>
          <span>{recruit.stability}</span>
        </header>
        {[
          ["North Harbor", 82, "Coach trust · early role"],
          ["Coast State", 71, "Location · NIL ceiling"],
          ["Auburn Hills", 58, "Pro pathway · facilities"]
        ].map(([school, value, reason], index) => (
          <div key={school}>
            <span>
              <strong>
                {index + 1}. {school}
              </strong>
              <small>{reason}</small>
            </span>
            <i>
              <b style={{ width: `${value}%` }} />
            </i>
          </div>
        ))}
      </section>
      <dl className="mgmt-recruit-facts">
        <div>
          <dt>Top priority</dt>
          <dd>{recruit.priority}</dd>
        </div>
        <div>
          <dt>Relationship</dt>
          <dd>{recruit.relationship}</dd>
        </div>
        <div>
          <dt>Roster fit</dt>
          <dd>{recruit.fit}</dd>
        </div>
        <div>
          <dt>Projected role</dt>
          <dd>{recruit.projectedRole}</dd>
        </div>
      </dl>
      <section className="mgmt-recruit-actions">
        <header>
          <strong>Preview next action</strong>
          <span>28 weekly points remain</span>
        </header>
        <button className="is-recommended" type="button">
          <span>
            <strong>Head coach call</strong>
            <small>Addresses coach trust · likely positive movement</small>
          </span>
          <b>6 pts</b>
        </button>
        <button type="button">
          <span>
            <strong>Confirm campus visit</strong>
            <small>Uses Nov 14 slot · strong priority match</small>
          </span>
          <b>10 pts</b>
        </button>
        <button type="button">
          <span>
            <strong>Structure NIL range</strong>
            <small>$230k midpoint · $1.42m remains</small>
          </span>
          <b>$</b>
        </button>
      </section>
    </aside>
  );
}

function RecruitingPriorityBoard(): React.JSX.Element {
  const [selectedId, setSelectedId] = useState("malik-sloan");
  const selected =
    recruits.find((recruit) => recruit.id === selectedId) ?? recruits[0]!;
  return (
    <div className="mgmt-recruiting-a">
      <section className="mgmt-recruiting-board">
        <div className="mgmt-recruiting-kpis">
          <SummaryMetric
            detail="68 of 96 allocated"
            label="Weekly attention"
            tone="warning"
            value="28 remain"
          />
          <SummaryMetric
            detail="1 soft commit · 5 open"
            label="Board state"
            value="6 active"
          />
          <SummaryMetric
            detail="4 projected openings"
            label="Scholarships"
            value="4"
          />
          <SummaryMetric
            detail="$385k planned"
            label="NIL recruiting pool"
            value="$1.42m"
          />
          <SummaryMetric
            detail="Lead guard · wing · big"
            label="Class needs"
            tone="info"
            value="3"
          />
        </div>
        <div className="mgmt-recruit-toolbar">
          <label>
            <span>Search board</span>
            <input placeholder="Player, position, archetype…" />
          </label>
          <button className="is-active" type="button">
            Active board · 6
          </button>
          <button type="button">Recommended</button>
          <button type="button">Roster needs</button>
          <button type="button">Compare</button>
          <button type="button">Saved plan ▾</button>
        </div>
        <div className="mgmt-recruit-table" role="table">
          <div className="mgmt-recruit-head" role="row">
            <span>Rank / prospect</span>
            <span>Scout</span>
            <span>Interest</span>
            <span>Leader / state</span>
            <span>Invested</span>
            <span>Visit</span>
            <span>NIL expectation</span>
            <span>Key trend</span>
          </div>
          {recruits.map((recruit) => (
            <button
              className={`mgmt-recruit-row${
                recruit.id === selectedId ? " is-selected" : ""
              }`}
              key={recruit.id}
              onClick={() => setSelectedId(recruit.id)}
              role="row"
              type="button"
            >
              <span role="cell">
                <b>#{recruit.rank}</b>
                <RecruitIdentity compact recruit={recruit} />
              </span>
              <span role="cell">
                <strong>{recruit.rating}</strong>
                <small>82% conf.</small>
              </span>
              <span role="cell">
                <Status tone={recruit.interestTone}>{recruit.interest}</Status>
                <small>{recruit.relationship.split(" · ")[0]}</small>
              </span>
              <span role="cell">
                <strong>{recruit.leader}</strong>
                <small>{recruit.commitment}</small>
              </span>
              <span role="cell">
                <strong>{recruit.attention} pts</strong>
                <i>
                  <b style={{ width: `${(recruit.attention / 20) * 100}%` }} />
                </i>
              </span>
              <span role="cell">
                <strong>{recruit.visit}</strong>
                <small>
                  {recruit.visit === "Completed"
                    ? "Positive result"
                    : "1 slot available"}
                </small>
              </span>
              <span role="cell">
                <strong>{recruit.nil}</strong>
                <small>Estimated</small>
              </span>
              <span
                className={
                  recruit.trend.startsWith("↓")
                    ? "tone-warning"
                    : recruit.trend.startsWith("↑")
                      ? "tone-success"
                      : ""
                }
                role="cell"
              >
                {recruit.trend}
              </span>
            </button>
          ))}
        </div>
        <footer className="mgmt-recruit-footer">
          <div>
            <button
              aria-label="Select all active prospects"
              aria-pressed="false"
              className="mgmt-select-all"
              type="button"
            >
              ✓
            </button>
            <span>0 selected · batch actions appear after selection</span>
          </div>
          <span>Auto-manage: 2 low-priority prospects</span>
          <button type="button">Preview class composition</button>
        </footer>
      </section>
      <RecruitInspector recruit={selected} />
    </div>
  );
}

const needLanes = [
  {
    title: "Lead guard",
    need: "Critical · 34 min graduate",
    scholarship: "1 planned",
    recruitIds: ["malik-sloan", "jaylen-price"]
  },
  {
    title: "Two-way wing",
    need: "High · only 1 returner",
    scholarship: "1–2 planned",
    recruitIds: ["devon-ivey", "trey-hollis"]
  },
  {
    title: "Future frontcourt",
    need: "Medium · 2 seniors",
    scholarship: "1 planned",
    recruitIds: ["anton-bekker", "cameron-vale"]
  }
] as const;

function RecruitingClassBuilder(): React.JSX.Element {
  const [selectedId, setSelectedId] = useState("malik-sloan");
  const selected =
    recruits.find((recruit) => recruit.id === selectedId) ?? recruits[0]!;
  return (
    <div className="mgmt-recruiting-b">
      <section className="mgmt-class-builder">
        <div className="mgmt-class-plan">
          <header>
            <span>
              <small>2027 class plan</small>
              <strong>4 scholarships · 3 roster needs</strong>
            </span>
            <button type="button">Edit class strategy</button>
          </header>
          <div className="mgmt-scholarship-strip">
            <span className="is-focus">
              <b>1</b>
              Lead guard
              <small>Sloan leads</small>
            </span>
            <span className="is-focus">
              <b>2</b>
              Two-way wing
              <small>Ivey target</small>
            </span>
            <span>
              <b>3</b>
              Frontcourt
              <small>Bekker target</small>
            </span>
            <span className="is-open">
              <b>4</b>
              Best available
              <small>Unassigned</small>
            </span>
          </div>
          <footer>
            <span>
              Projected class rank: <strong>#21–34</strong>
            </span>
            <span>
              Planned NIL: <strong>$510–660k</strong>
            </span>
            <span>
              Returning minutes: <strong>53%</strong>
            </span>
            <span>
              Class balance: <strong className="tone-success">Healthy</strong>
            </span>
          </footer>
        </div>
        <div className="mgmt-need-board">
          {needLanes.map((lane) => (
            <section key={lane.title}>
              <header>
                <span>
                  <small>{lane.need}</small>
                  <h2>{lane.title}</h2>
                  <p>{lane.scholarship}</p>
                </span>
                <button type="button">•••</button>
              </header>
              {lane.recruitIds.map((id, index) => {
                const recruit = recruits.find((item) => item.id === id)!;
                return (
                  <button
                    className={`mgmt-candidate-card${
                      id === selectedId ? " is-selected" : ""
                    }`}
                    key={id}
                    onClick={() => setSelectedId(id)}
                    type="button"
                  >
                    <span className="mgmt-candidate-priority">
                      {index === 0 ? "FOCUS" : "CONTINGENCY"}
                    </span>
                    <RecruitIdentity recruit={recruit} />
                    <div className="mgmt-candidate-fit">
                      <span>
                        <small>FIT</small>
                        <strong>{recruit.fit.split(" · ")[0]}</strong>
                      </span>
                      <span>
                        <small>INTEREST</small>
                        <strong>{recruit.interest}</strong>
                      </span>
                      <span>
                        <small>RANGE</small>
                        <strong>{recruit.rating}</strong>
                      </span>
                    </div>
                    <p>{recruit.fit.split(" · ")[1]}</p>
                    <footer>
                      <span
                        className={
                          recruit.trend.startsWith("↓")
                            ? "tone-warning"
                            : "tone-success"
                        }
                      >
                        {recruit.trend}
                      </span>
                      <strong>{recruit.attention} pts</strong>
                    </footer>
                  </button>
                );
              })}
              <button className="mgmt-add-candidate" type="button">
                + Add candidate from national pool
              </button>
            </section>
          ))}
        </div>
      </section>
      <aside className="mgmt-inspector mgmt-class-action">
        <header>
          <span className="mgmt-kicker">Selected candidate</span>
          <RecruitIdentity recruit={selected} />
          <Status tone={selected.interestTone}>
            {selected.interest} interest
          </Status>
        </header>
        <section className="mgmt-fit-verdict">
          <span>Class-plan verdict</span>
          <strong>{selected.fit}</strong>
          <p>
            {selected.projectedRole}. This pursuit addresses{" "}
            {selected.priority.toLowerCase()} and does not block another current
            target.
          </p>
        </section>
        <div className="mgmt-action-preview">
          <header>
            <span>
              <small>Recommended next action</small>
              <strong>Head coach call</strong>
            </span>
            <b>6 pts</b>
          </header>
          <dl>
            <div>
              <dt>Weekly attention</dt>
              <dd>28 → 22 remaining</dd>
            </div>
            <div>
              <dt>Relationship effect</dt>
              <dd className="tone-success">Likely positive</dd>
            </div>
            <div>
              <dt>Priority addressed</dt>
              <dd>{selected.priority.split(" + ")[0]}</dd>
            </div>
            <div>
              <dt>NIL impact</dt>
              <dd>No commitment yet</dd>
            </div>
          </dl>
          <p>
            Likely to improve North Harbor's position because the player values
            direct coach attention and the current leader has not scheduled a
            visit.
          </p>
          <button className="mgmt-primary-action" type="button">
            Add to weekly plan
          </button>
        </div>
        <section className="mgmt-class-race-mini">
          <header>
            <strong>Why North Harbor fits</strong>
            <button type="button">Full recruit</button>
          </header>
          <span>1. Clear role path after Marcus Cole</span>
          <span>2. Strongest head-coach relationship</span>
          <span>3. Pace-and-space system matches creation</span>
          <small>Concern: Coast State can offer a higher NIL ceiling.</small>
        </section>
        <footer>
          <button type="button">Move to watch</button>
          <button type="button">Compare candidates</button>
        </footer>
      </aside>
    </div>
  );
}

const profileTabs = [
  "Overview",
  "Ratings",
  "Statistics",
  "Game Log",
  "Shot Chart",
  "Development",
  "Personality",
  "Chemistry",
  "NIL",
  "Career"
] as const;

function ProfileTabs(): React.JSX.Element {
  return (
    <nav className="mgmt-profile-tabs" aria-label="Player profile sections">
      {profileTabs.map((tab) => (
        <button
          className={tab === "Overview" ? "is-active" : undefined}
          key={tab}
          type="button"
        >
          {tab}
        </button>
      ))}
    </nav>
  );
}

function PlayerProfileHeader(): React.JSX.Element {
  const player = playerById("marcus-cole");
  return (
    <header className="mgmt-profile-identity">
      <CharacterAvatar
        appearance={player.appearance}
        badge={player.number}
        identityKey={player.id}
        label={`${player.name} portrait`}
        name={player.name}
        size="hero"
      />
      <div className="mgmt-profile-name">
        <span className="mgmt-kicker">North Harbor · #03</span>
        <h2>Marcus Cole</h2>
        <p>PG · Senior · 6′2″ · Table-setting creator</p>
        <span>
          <Status tone="success">Starter · lead guard</Status>
          <Status tone="success">Morale: very good</Status>
          <Status tone="warning">Draft: late 2nd</Status>
        </span>
      </div>
      <div className="mgmt-profile-overall">
        <strong>85</strong>
        <span>OVERALL</span>
        <small>+3 this season</small>
      </div>
      <div className="mgmt-profile-quick">
        <span>
          <small>MINUTES</small>
          <strong>34.0</strong>
        </span>
        <span>
          <small>NIL VALUE</small>
          <strong>$182k</strong>
        </span>
        <span>
          <small>CHEMISTRY</small>
          <strong>88</strong>
        </span>
        <span>
          <small>ROLE</small>
          <strong>Thriving</strong>
        </span>
      </div>
      <button type="button">Player actions ▾</button>
    </header>
  );
}

function PlayerDecisionBrief(): React.JSX.Element {
  return (
    <div className="mgmt-player-a">
      <section className="mgmt-profile-surface">
        <PlayerProfileHeader />
        <ProfileTabs />
        <div className="mgmt-decision-brief-grid">
          <section className="mgmt-interpretation">
            <span className="mgmt-kicker">Coach's read</span>
            <h2>Your offense works because he controls its decisions.</h2>
            <p>
              Starting point guard and primary creator. Excellent relationship
              with the coaching staff. Satisfied with his role, but his rising
              draft stock makes returning unlikely.
            </p>
            <div className="mgmt-primary-stat-line mgmt-primary-stat-line--large">
              {playerManagement["marcus-cole"]!.primaryStats.map((stat) => {
                const [value, ...rest] = stat.split(" ");
                return (
                  <span key={stat}>
                    <strong>{value}</strong>
                    <small>{rest.join(" ")}</small>
                  </span>
                );
              })}
            </div>
            <div className="mgmt-efficiency-summary">
              <div>
                <span>Efficiency</span>
                <strong>58.7 TS%</strong>
                <small className="tone-success">+2.9 vs team average</small>
              </div>
              <p>
                Strong rim and free-throw efficiency offset average pull-up
                shooting. Usage increased without a turnover penalty.
              </p>
              <button type="button">Expand shooting breakdown</button>
            </div>
          </section>
          <section className="mgmt-current-decisions">
            <header>
              <span>
                <small>What matters now</small>
                <h2>2 player decisions</h2>
              </span>
              <Status tone="warning">1 this week</Status>
            </header>
            <article className="is-primary">
              <span>DRAFT RELATIONSHIP</span>
              <h3>Schedule an honest draft conversation</h3>
              <p>
                His evaluation moved from “return likely” to “late second
                round.” He values transparency more than a return promise.
              </p>
              <div>
                <span>
                  <small>Trust</small>
                  <strong className="tone-success">Likely +</strong>
                </span>
                <span>
                  <small>Draft choice</small>
                  <strong>No direct change</strong>
                </span>
                <span>
                  <small>Timing</small>
                  <strong>After next game</strong>
                </span>
              </div>
              <button className="mgmt-primary-action" type="button">
                Schedule conversation
              </button>
            </article>
            <article>
              <span>NIL · REVIEW IN 3 WEEKS</span>
              <h3>Current agreement is fair</h3>
              <p>
                $182k value against a $175k agreement. No action is required.
              </p>
              <button type="button">Open NIL detail</button>
            </article>
          </section>
          <section className="mgmt-profile-categories">
            <header>
              <strong>Basketball profile</strong>
              <button type="button">All ratings</button>
            </header>
            {[
              ["Creation", 91, "Elite handle and advantage creation"],
              ["Playmaking", 89, "Best live-dribble passer on roster"],
              ["Shooting", 80, "Reliable catch-and-shoot; average pull-up"],
              ["Perimeter defense", 77, "Sound positioning, limited length"],
              ["Athleticism", 84, "Strong burst, average vertical pop"]
            ].map(([category, value, reason]) => (
              <div key={category}>
                <span>
                  <strong>{category}</strong>
                  <small>{reason}</small>
                </span>
                <i>
                  <b style={{ width: `${value}%` }} />
                </i>
                <strong>{value}</strong>
              </div>
            ))}
          </section>
          <section className="mgmt-profile-status-grid">
            <StatusReason
              label="Morale"
              reason="Winning, staff trust, and role clarity"
              tone="success"
              value="Very good"
            />
            <StatusReason
              label="Role satisfaction"
              reason="Starts, closes, and leads creation"
              tone="success"
              value="Thriving"
            />
            <StatusReason
              label="Chemistry"
              reason="Okafor pairing: +12.8 net in 24 shared min"
              tone="success"
              value="88 · excellent"
            />
            <StatusReason
              label="Development"
              reason="Passing +2 and decision +2 this season"
              tone="success"
              value="+3 overall"
            />
          </section>
        </div>
      </section>
    </div>
  );
}

function PlayerSeasonCockpit(): React.JSX.Element {
  return (
    <div className="mgmt-player-b">
      <section className="mgmt-profile-surface">
        <PlayerProfileHeader />
        <ProfileTabs />
        <div className="mgmt-cockpit-grid">
          <section className="mgmt-season-arc">
            <header>
              <span>
                <small>Season arc</small>
                <h2>Role stability is driving his best month.</h2>
              </span>
              <div>
                <button className="is-active" type="button">
                  Role + form
                </button>
                <button type="button">Development</button>
                <button type="button">Relationships</button>
              </div>
            </header>
            <div className="mgmt-causal-strip">
              <span>
                <small>ROLE</small>
                <strong>Primary creator</strong>
                <em>stable since Nov 18</em>
              </span>
              <i>→</i>
              <span>
                <small>USAGE</small>
                <strong>23% → 26%</strong>
                <em>without more turnovers</em>
              </span>
              <i>→</i>
              <span>
                <small>FORM</small>
                <strong>+4.8 net</strong>
                <em>last 8 games</em>
              </span>
              <i>→</i>
              <span>
                <small>OUTLOOK</small>
                <strong>Draft rising</strong>
                <em>late second round</em>
              </span>
            </div>
            <div className="mgmt-trend-chart">
              <div className="mgmt-chart-labels">
                <span>20</span>
                <span>16</span>
                <span>12</span>
                <span>8</span>
              </div>
              <svg
                aria-labelledby="cole-trend-title cole-trend-desc"
                role="img"
                viewBox="0 0 760 180"
              >
                <title id="cole-trend-title">
                  Marcus Cole scoring and role trend
                </title>
                <desc id="cole-trend-desc">
                  Eight-week line chart showing scoring rising after his primary
                  creator role became stable.
                </desc>
                <g className="grid">
                  <path d="M0 30H760M0 70H760M0 110H760M0 150H760" />
                </g>
                <path
                  className="area"
                  d="M0 136 95 127 190 120 285 104 380 100 475 78 570 68 665 47 760 38V180H0Z"
                />
                <path
                  className="line"
                  d="M0 136 95 127 190 120 285 104 380 100 475 78 570 68 665 47 760 38"
                />
                <path className="role-marker" d="M286 0V180" />
                <text x="298" y="22">
                  PRIMARY CREATOR ROLE LOCKED
                </text>
                {[0, 95, 190, 285, 380, 475, 570, 665, 760].map((x, index) => (
                  <circle
                    className="point"
                    cx={x}
                    cy={[136, 127, 120, 104, 100, 78, 68, 47, 38][index]}
                    key={x}
                    r="4"
                  />
                ))}
              </svg>
              <div className="mgmt-chart-axis">
                <span>NOV 18</span>
                <span>DEC 2</span>
                <span>DEC 16</span>
                <span>DEC 30</span>
                <span>JAN 13</span>
                <span>JAN 24</span>
              </div>
            </div>
            <footer>
              <span>
                <strong>16.8 PPG</strong>
                <small>season · 14.2 first month</small>
              </span>
              <span>
                <strong>7.4 APG</strong>
                <small>career high · +1.3</small>
              </span>
              <span>
                <strong>2.1 TOV</strong>
                <small>stable at higher usage</small>
              </span>
              <span>
                <strong>58.7 TS%</strong>
                <small className="tone-success">+2.9 vs team</small>
              </span>
              <button type="button">View data table</button>
            </footer>
          </section>
          <aside className="mgmt-cockpit-evidence">
            <header>
              <span className="mgmt-kicker">Current development arc</span>
              <h2>What is changing — and why</h2>
            </header>
            <section className="mgmt-relationship-focus">
              <header>
                <strong>Most important relationship</strong>
                <button type="button">All chemistry</button>
              </header>
              <div>
                <span>
                  <CharacterAvatar
                    appearance={playerById("marcus-cole").appearance}
                    badge="03"
                    identityKey="marcus-cole"
                    name="Marcus Cole"
                    size="card"
                  />
                  <strong>Cole</strong>
                </span>
                <i>
                  <b>24 shared min</b>
                  <em>+12.8 net · 92 chem</em>
                </i>
                <span>
                  <CharacterAvatar
                    appearance={playerById("jalen-okafor").appearance}
                    badge="24"
                    identityKey="jalen-okafor"
                    name="Jalen Okafor"
                    size="card"
                  />
                  <strong>Okafor</strong>
                </span>
              </div>
              <p>
                Okafor's screen timing creates Cole's best driving lanes; Cole
                assists 38% of Okafor's made baskets.
              </p>
            </section>
            <section className="mgmt-change-log">
              <header>
                <strong>Recent turning points</strong>
                <span>Last 6 weeks</span>
              </header>
              <article>
                <i className="is-success" />
                <span>
                  <small>JAN 20 · VS FOX VALLEY</small>
                  <strong>Career-high 13 assists</strong>
                  <p>Staff trust moved from strong to excellent.</p>
                </span>
              </article>
              <article>
                <i className="is-warning" />
                <span>
                  <small>JAN 12 · DRAFT EVALUATION</small>
                  <strong>Entered late-second-round range</strong>
                  <p>Return outlook shifted from likely to uncertain.</p>
                </span>
              </article>
              <article>
                <i className="is-info" />
                <span>
                  <small>DEC 19 · ROLE REVIEW</small>
                  <strong>Closing creator role confirmed</strong>
                  <p>Role satisfaction has remained exceptional since.</p>
                </span>
              </article>
            </section>
            <section className="mgmt-next-decision">
              <span>Next coach decision</span>
              <strong>Draft conversation after Lakehurst</strong>
              <p>
                Likely to improve trust; does not directly change his choice.
              </p>
              <button className="mgmt-primary-action" type="button">
                Preview conversation
              </button>
            </section>
          </aside>
        </div>
      </section>
    </div>
  );
}

function PrototypeContent({
  concept
}: {
  concept: ManagementPrototypeId;
}): React.JSX.Element {
  switch (concept) {
    case "rotation-a":
      return <RotationAllocation />;
    case "rotation-b":
      return <RotationTimeline />;
    case "rotation-b-reset":
      return <RotationTimelineReset />;
    case "rotation-c":
      return <RotationLineupFirst />;
    case "roster-a":
      return <RosterLedger />;
    case "roster-b":
      return <RosterDepthMap />;
    case "recruiting-a":
      return <RecruitingPriorityBoard />;
    case "recruiting-b":
      return <RecruitingClassBuilder />;
    case "player-a":
      return <PlayerDecisionBrief />;
    case "player-b":
      return <PlayerSeasonCockpit />;
  }
}

export function ManagementPrototypeApp({
  initialConcept
}: {
  initialConcept: ManagementPrototypeId;
}): React.JSX.Element {
  const [concept, setConcept] = useState(initialConcept);
  const content = useMemo(
    () => <PrototypeContent concept={concept} />,
    [concept]
  );

  function changeConcept(next: ManagementPrototypeId) {
    setConcept(next);
    const url = new URL(window.location.href);
    url.searchParams.set("prototype", next);
    window.history.replaceState({}, "", url);
  }

  return (
    <PrototypeShell concept={concept} onChange={changeConcept}>
      {content}
    </PrototypeShell>
  );
}
