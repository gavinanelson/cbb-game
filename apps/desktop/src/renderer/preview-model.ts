import type { ProgramTab } from "./program-scouting.js";
import type { CharacterAppearance } from "./character-appearance.js";

export type RouteId =
  | "week-dashboard"
  | "inbox-news"
  | "recruiting"
  | "live-game"
  | "my-team"
  | "game-plan"
  | "practice-development"
  | "schemes"
  | "staff"
  | "nil-retention"
  | "program-overview"
  | "program-detail"
  | "facilities"
  | "finances-boosters"
  | "schedule"
  | "league-overview"
  | "scores"
  | "standings"
  | "rankings"
  | "statistics"
  | "national-tournament"
  | "history"
  | "leaderboards"
  | "settings"
  | "new-dynasty"
  | "programs"
  | "roster"
  | "rotation";
export type DynastyMode = "program" | "coach";
export type Availability = "eligible" | "limited" | "ineligible";

export interface ProgramPreview {
  id: string;
  name: string;
  shortName: string;
  conference: string;
  region: string;
  prestige: string;
  rosterCount: number;
  arena: string;
  expectation: string;
  identity: string;
}

export interface PlayerPreview {
  id: string;
  number: string;
  name: string;
  appearance?: CharacterAppearance;
  position: string;
  classYear: string;
  height: string;
  hometown: string;
  overall: number;
  archetype: string;
  role: string;
  availability: Availability;
  availabilityLabel: string;
  maxMinutes: number;
  skills: ReadonlyArray<readonly [string, number]>;
  tendencies: ReadonlyArray<string>;
}

export interface RotationValidation {
  totalMinutes: number;
  remainingMinutes: number;
  assignedPlayers: number;
  isValid: boolean;
  globalIssues: string[];
  playerIssues: Record<string, string[]>;
}

interface ProgramLocation {
  programDetailProgramId?: string;
  programDetailReturnRoute?: RouteId;
  programTab?: ProgramTab;
  programTrail?: { programId: string; tab: ProgramTab }[];
}

export interface PreviewState extends ProgramLocation {
  programBehindGame?: ProgramLocation;
  route: RouteId;
  dynastyMode: DynastyMode;
  seedDraft: string;
  previewSeed: string;
  setupNotice: string | undefined;
  programQuery: string;
  conferenceFilter: string;
  selectedProgramId: string;
  selectedPlayerId: string;
  rotationMinutes: Record<string, string>;
  rotationNotice: string | undefined;
}

export const starterUniversePreview = Object.freeze({
  conferenceCount: 32,
  programCount: 365,
  regions: [
    {
      name: "Northeast",
      count: 68,
      descriptor: "Atlantic / metro / inland"
    },
    {
      name: "South",
      count: 165,
      descriptor: "Coastal / delta / upland"
    },
    {
      name: "Midwest",
      count: 70,
      descriptor: "Lakes / plains / river"
    },
    {
      name: "West",
      count: 62,
      descriptor: "Pacific / mountain / desert"
    }
  ] as const
});

export type PreviewAction =
  | { type: "navigate"; route: RouteId; replacedGameSource?: RouteId }
  | {
      type: "open-program-detail";
      programId: string;
      returnRoute: RouteId;
      tab?: ProgramTab;
    }
  | { type: "program-tab"; tab: ProgramTab }
  | { type: "scout-opponent"; programId: string }
  | { type: "close-program-detail"; returnToGame?: boolean }
  | { type: "set-mode"; mode: DynastyMode }
  | { type: "set-seed"; seed: string }
  | { type: "refresh-universe-preview" }
  | { type: "set-program-query"; query: string }
  | { type: "set-conference-filter"; conference: string }
  | { type: "select-program"; programId: string }
  | { type: "select-player"; playerId: string }
  | { type: "set-player-minutes"; playerId: string; value: string }
  | { type: "set-rotation-minutes"; minutes: Record<string, string> }
  | { type: "reset-rotation" }
  | { type: "validate-rotation" };

export const routes: ReadonlyArray<{
  id: RouteId;
  code: string;
  label: string;
  group: string;
}> = [
  {
    id: "week-dashboard",
    code: "WD",
    label: "Week Dashboard",
    group: "Home"
  },
  { id: "inbox-news", code: "IN", label: "Inbox & News", group: "Home" },
  { id: "recruiting", code: "RC", label: "Recruiting", group: "Home" },
  { id: "live-game", code: "GM", label: "Live Game", group: "Home" },
  { id: "my-team", code: "TM", label: "My Team", group: "Team Management" },
  { id: "rotation", code: "RT", label: "Rotations", group: "Team Management" },
  {
    id: "game-plan",
    code: "GP",
    label: "Game Plan",
    group: "Team Management"
  },
  {
    id: "practice-development",
    code: "PD",
    label: "Practice & Development",
    group: "Team Management"
  },
  { id: "schemes", code: "SC", label: "Schemes", group: "Team Management" },
  { id: "staff", code: "ST", label: "Staff", group: "Team Management" },
  {
    id: "nil-retention",
    code: "NR",
    label: "NIL & Retention",
    group: "Team Management"
  },
  {
    id: "program-overview",
    code: "PO",
    label: "Program Overview",
    group: "Program"
  },
  {
    id: "program-detail",
    code: "PD",
    label: "Program Dossier",
    group: "League"
  },
  { id: "facilities", code: "FA", label: "Facilities", group: "Program" },
  {
    id: "finances-boosters",
    code: "FB",
    label: "Finances & Boosters",
    group: "Program"
  },
  { id: "schedule", code: "SH", label: "Schedule", group: "Program" },
  {
    id: "league-overview",
    code: "LG",
    label: "League Overview",
    group: "League"
  },
  { id: "programs", code: "PR", label: "Programs", group: "League" },
  { id: "scores", code: "SO", label: "Scores", group: "League" },
  { id: "standings", code: "SD", label: "Standings", group: "League" },
  { id: "rankings", code: "RK", label: "Rankings", group: "League" },
  { id: "statistics", code: "SX", label: "Statistics", group: "League" },
  {
    id: "national-tournament",
    code: "NT",
    label: "National Tournament",
    group: "League"
  },
  { id: "history", code: "HI", label: "History", group: "League" },
  {
    id: "leaderboards",
    code: "LB",
    label: "Leaderboards",
    group: "League"
  },
  { id: "settings", code: "SE", label: "Settings", group: "Settings" },
  { id: "new-dynasty", code: "ND", label: "New dynasty", group: "Start" },
  { id: "roster", code: "RS", label: "Roster preview", group: "Team" }
];

export const programs: ProgramPreview[] = [
  {
    id: "north-harbor",
    name: "North Harbor University",
    shortName: "North Harbor",
    conference: "Atlantic Foundry",
    region: "Northeast",
    prestige: "A−",
    rosterCount: 15,
    arena: "Breakwater Pavilion",
    expectation: "Reach the national second weekend",
    identity: "Experienced guards, switch-heavy defense"
  },
  {
    id: "redwood-state",
    name: "Redwood State",
    shortName: "Redwood State",
    conference: "Pacific Timberline",
    region: "Pacific",
    prestige: "A",
    rosterCount: 14,
    arena: "Canopy Center",
    expectation: "Contend for the national title",
    identity: "Pressure defense, vertical spacing"
  },
  {
    id: "lakehurst-tech",
    name: "Lakehurst Tech",
    shortName: "Lakehurst Tech",
    conference: "Great Lakes Union",
    region: "Great Lakes",
    prestige: "B+",
    rosterCount: 15,
    arena: "Foundry Hall",
    expectation: "Finish in the conference top four",
    identity: "Five-out offense, veteran frontcourt"
  },
  {
    id: "plains-union",
    name: "Plains Union",
    shortName: "Plains Union",
    conference: "Frontier Athletic",
    region: "Plains",
    prestige: "B",
    rosterCount: 13,
    arena: "Grain Exchange Arena",
    expectation: "Return to postseason play",
    identity: "Half-court defense, offensive rebounding"
  },
  {
    id: "port-mason",
    name: "Port Mason College",
    shortName: "Port Mason",
    conference: "Atlantic Foundry",
    region: "Mid-Atlantic",
    prestige: "B−",
    rosterCount: 14,
    arena: "Dockyard Fieldhouse",
    expectation: "Post a winning conference record",
    identity: "Transition pace, deep wing rotation"
  },
  {
    id: "iron-range",
    name: "Iron Range University",
    shortName: "Iron Range",
    conference: "Great Lakes Union",
    region: "Upper Midwest",
    prestige: "C+",
    rosterCount: 15,
    arena: "Ore House",
    expectation: "Develop the sophomore class",
    identity: "Physical screens, compact defense"
  },
  {
    id: "desert-vista",
    name: "Desert Vista",
    shortName: "Desert Vista",
    conference: "Frontier Athletic",
    region: "Southwest",
    prestige: "B",
    rosterCount: 14,
    arena: "Mesa Forum",
    expectation: "Challenge for a conference bye",
    identity: "Early offense, aggressive closeouts"
  },
  {
    id: "fox-valley",
    name: "Fox Valley State",
    shortName: "Fox Valley",
    conference: "Great Lakes Union",
    region: "Midwest",
    prestige: "C",
    rosterCount: 13,
    arena: "Paper Mill Gym",
    expectation: "Build a top-half defense",
    identity: "Young guards, deliberate tempo"
  }
];

export const roster: PlayerPreview[] = [
  {
    id: "marcus-cole",
    number: "03",
    name: "Marcus Cole",
    appearance: { skinTone: 5, hairStyle: 6, faceShape: 2 },
    position: "PG",
    classYear: "Senior",
    height: "6′2″",
    hometown: "Dunbar, ME",
    overall: 85,
    archetype: "Table-setting creator",
    role: "Lead guard",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Handle", 88],
      ["Passing", 91],
      ["Perimeter shot", 82],
      ["Point defense", 79],
      ["Speed", 86],
      ["Decision", 90]
    ],
    tendencies: ["Drive and kick", "Reject high screen", "Late-clock creator"]
  },
  {
    id: "tariq-benton",
    number: "12",
    name: "Tariq Benton",
    appearance: { skinTone: 6, hairStyle: 3, facialHair: 2 },
    position: "SG",
    classYear: "Junior",
    height: "6′5″",
    hometown: "New Carthage, PA",
    overall: 82,
    archetype: "Two-way stopper",
    role: "Primary wing defender",
    availability: "limited",
    availabilityLabel: "Contact limit · 28 min",
    maxMinutes: 28,
    skills: [
      ["Handle", 72],
      ["Passing", 70],
      ["Perimeter shot", 78],
      ["Point defense", 88],
      ["Speed", 84],
      ["Decision", 80]
    ],
    tendencies: ["Chase over screens", "Attack closeouts", "Low-usage spacer"]
  },
  {
    id: "jalen-okafor",
    number: "24",
    name: "Jalen Okafor",
    appearance: { skinTone: 6, hairStyle: 5, faceShape: 3 },
    position: "C",
    classYear: "Sophomore",
    height: "6′10″",
    hometown: "Brighton, NJ",
    overall: 83,
    archetype: "Mobile rim anchor",
    role: "Starting center",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Interior finish", 86],
      ["Screening", 84],
      ["Rebounding", 88],
      ["Rim defense", 87],
      ["Strength", 82],
      ["Decision", 76]
    ],
    tendencies: ["Short roll", "Drop coverage", "Crash offensive glass"]
  },
  {
    id: "andres-reyes",
    number: "01",
    name: "Andrés Reyes",
    appearance: { skinTone: 4, hairStyle: 2, accessory: 3 },
    position: "G",
    classYear: "Junior",
    height: "6′4″",
    hometown: "Solana, TX",
    overall: 81,
    archetype: "Bench shot maker",
    role: "Starting combo guard",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Handle", 83],
      ["Passing", 78],
      ["Perimeter shot", 85],
      ["Point defense", 71],
      ["Speed", 82],
      ["Decision", 77]
    ],
    tendencies: ["Pull-up three", "Second-side pick-and-roll", "Push tempo"]
  },
  {
    id: "noah-ford",
    number: "31",
    name: "Noah Ford",
    appearance: { skinTone: 2, hairStyle: 1, facialHair: 3 },
    position: "PF",
    classYear: "Senior",
    height: "6′8″",
    hometown: "Sawyer, OH",
    overall: 80,
    archetype: "Connector forward",
    role: "Starting forward",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Interior finish", 79],
      ["Passing", 82],
      ["Perimeter shot", 76],
      ["Rebounding", 81],
      ["Strength", 84],
      ["Decision", 85]
    ],
    tendencies: ["Elbow facilitator", "Slip screens", "Tag from weak side"]
  },
  {
    id: "eli-kline",
    number: "15",
    name: "Eli Kline",
    appearance: { skinTone: 1, hairStyle: 4, hairColor: 3 },
    position: "SF",
    classYear: "Freshman",
    height: "6′7″",
    hometown: "Northgate, VT",
    overall: 76,
    archetype: "Movement shooter",
    role: "Sixth man",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Handle", 70],
      ["Passing", 68],
      ["Perimeter shot", 84],
      ["Point defense", 73],
      ["Speed", 77],
      ["Decision", 69]
    ],
    tendencies: ["Sprint off pin-downs", "Quick release", "Top-lock vulnerable"]
  },
  {
    id: "darius-morris",
    number: "05",
    name: "Darius Morris",
    appearance: { skinTone: 5, hairStyle: 2, accessory: 2 },
    position: "PG",
    classYear: "Freshman",
    height: "6′1″",
    hometown: "Mercer, MD",
    overall: 73,
    archetype: "Change-of-pace guard",
    role: "Reserve point guard",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Handle", 80],
      ["Passing", 77],
      ["Perimeter shot", 69],
      ["Point defense", 72],
      ["Speed", 85],
      ["Decision", 68]
    ],
    tendencies: ["Early drag screen", "Paint touch", "Pressure the ball"]
  },
  {
    id: "caleb-shaw",
    number: "42",
    name: "Caleb Shaw",
    appearance: { skinTone: 3, hairStyle: 6, facialHair: 4 },
    position: "C",
    classYear: "Senior",
    height: "6′11″",
    hometown: "Loring, MA",
    overall: 74,
    archetype: "Screen-and-rebound big",
    role: "Reserve center",
    availability: "eligible",
    availabilityLabel: "Eligible",
    maxMinutes: 40,
    skills: [
      ["Interior finish", 76],
      ["Screening", 87],
      ["Rebounding", 82],
      ["Rim defense", 78],
      ["Strength", 88],
      ["Decision", 74]
    ],
    tendencies: ["Deep drop", "Roll hard", "Outlet immediately"]
  },
  {
    id: "luca-wynn",
    number: "20",
    name: "Luca Wynn",
    appearance: { skinTone: 2, hairStyle: 4, accessory: 1 },
    position: "F",
    classYear: "Freshman",
    height: "6′8″",
    hometown: "Harbor Point, CT",
    overall: 71,
    archetype: "Developmental forward",
    role: "Redshirt year",
    availability: "ineligible",
    availabilityLabel: "Redshirt · ineligible",
    maxMinutes: 0,
    skills: [
      ["Interior finish", 70],
      ["Passing", 66],
      ["Perimeter shot", 73],
      ["Rebounding", 75],
      ["Strength", 71],
      ["Decision", 65]
    ],
    tendencies: ["Face-up drive", "Weak-side rebound", "Switch selectively"]
  },
  {
    id: "owen-hart",
    number: "11",
    name: "Owen Hart",
    position: "G",
    classYear: "Sophomore",
    height: "6′3″",
    hometown: "Wicklow, NY",
    overall: 72,
    archetype: "Combo reserve",
    role: "Development group",
    availability: "ineligible",
    availabilityLabel: "Academic hold · ineligible",
    maxMinutes: 0,
    skills: [
      ["Handle", 75],
      ["Passing", 72],
      ["Perimeter shot", 74],
      ["Point defense", 69],
      ["Speed", 76],
      ["Decision", 67]
    ],
    tendencies: ["Secondary handler", "Catch-and-shoot", "Go under screens"]
  }
];

export const initialRotationMinutes: Record<string, string> = {
  "marcus-cole": "34",
  "tariq-benton": "28",
  "jalen-okafor": "30",
  "andres-reyes": "27",
  "noah-ford": "25",
  "eli-kline": "22",
  "darius-morris": "18",
  "caleb-shaw": "16",
  "luca-wynn": "0",
  "owen-hart": "0"
};

export function createInitialPreviewState(): PreviewState {
  return {
    route: "week-dashboard",
    dynastyMode: "program",
    seedDraft: "8675309",
    previewSeed: "8675309",
    setupNotice: undefined,
    programQuery: "",
    conferenceFilter: "all",
    selectedProgramId: programs[0]!.id,
    selectedPlayerId: roster[0]!.id,
    rotationMinutes: { ...initialRotationMinutes },
    rotationNotice: undefined
  };
}

export function validateSeed(seed: string): string | undefined {
  if (!/^(0|[1-9]\d{0,19})$/.test(seed)) {
    return "Enter an unsigned whole-number seed with no more than 20 digits.";
  }
  if (BigInt(seed) > 18_446_744_073_709_551_615n) {
    return "Seed must fit the supported unsigned 64-bit range.";
  }
  return undefined;
}

export function filterPrograms(
  query: string,
  conference: string
): ProgramPreview[] {
  const normalized = query.trim().toLocaleLowerCase();
  return programs.filter((program) => {
    const matchesConference =
      conference === "all" || program.conference === conference;
    const matchesQuery =
      normalized.length === 0 ||
      [
        program.name,
        program.shortName,
        program.conference,
        program.region,
        program.arena
      ].some((value) => value.toLocaleLowerCase().includes(normalized));
    return matchesConference && matchesQuery;
  });
}

export function validateRotation(
  minutesByPlayer: Record<string, string>
): RotationValidation {
  const playerIssues: Record<string, string[]> = {};
  let totalMinutes = 0;
  let assignedPlayers = 0;

  for (const player of roster) {
    const raw = minutesByPlayer[player.id] ?? "";
    const value = Number(raw);
    const issues: string[] = [];

    if (raw.trim() === "" || !Number.isInteger(value) || value < 0) {
      issues.push("Enter zero or a positive whole number.");
    } else {
      totalMinutes += value;
      if (value > 0) {
        assignedPlayers += 1;
      }
      if (player.availability === "ineligible" && value !== 0) {
        issues.push("Ineligible players must have 0 minutes.");
      } else if (value > player.maxMinutes) {
        issues.push(
          `Minutes cannot exceed ${player.maxMinutes} for this player.`
        );
      }
    }

    if (issues.length > 0) {
      playerIssues[player.id] = issues;
    }
  }

  const globalIssues: string[] = [];
  if (totalMinutes !== 200) {
    globalIssues.push(
      totalMinutes < 200
        ? `Assign ${200 - totalMinutes} more team minutes.`
        : `Remove ${totalMinutes - 200} team minutes.`
    );
  }
  if (assignedPlayers < 5) {
    globalIssues.push("Assign minutes to at least five eligible players.");
  }

  return {
    totalMinutes,
    remainingMinutes: 200 - totalMinutes,
    assignedPlayers,
    isValid:
      globalIssues.length === 0 && Object.keys(playerIssues).length === 0,
    globalIssues,
    playerIssues
  };
}

function withoutProgram({
  programBehindGame: _behind,
  programTrail: _trail,
  programTab: _tab,
  programDetailProgramId: _program,
  programDetailReturnRoute: _return,
  ...rest
}: PreviewState): PreviewState {
  return rest;
}

export function previewReducer(
  state: PreviewState,
  action: PreviewAction
): PreviewState {
  switch (action.type) {
    case "navigate": {
      if (state.route === "program-detail" && action.route !== "live-game") {
        return { ...withoutProgram(state), route: action.route };
      }
      if (
        state.route === "program-detail" &&
        state.programDetailReturnRoute === "live-game"
      ) {
        // A different final opened from scouting replaces the previous game.
        // Its Back action must not cycle between this school and the new final.
        const { programBehindGame, ...rest } = state;
        return {
          ...rest,
          route: action.route,
          programDetailReturnRoute:
            programBehindGame?.programDetailReturnRoute ??
            action.replacedGameSource ??
            "week-dashboard"
        };
      }
      return { ...state, route: action.route };
    }
    case "open-program-detail": {
      return {
        ...withoutProgram(state),
        ...(action.returnRoute === "live-game" &&
        state.programDetailProgramId &&
        state.programDetailReturnRoute
          ? {
              programBehindGame: {
                programDetailProgramId: state.programDetailProgramId,
                programDetailReturnRoute: state.programDetailReturnRoute,
                programTab: state.programTab ?? "Feed",
                programTrail: state.programTrail ?? []
              }
            }
          : {}),
        route: "program-detail",
        programDetailProgramId: action.programId,
        programTrail: [],
        programTab: action.tab ?? "Feed",
        programDetailReturnRoute: action.returnRoute
      };
    }
    case "program-tab":
      return { ...state, programTab: action.tab };
    case "scout-opponent":
      return state.programDetailProgramId
        ? {
            ...state,
            programDetailProgramId: action.programId,
            programTab: "Feed",
            programTrail: [
              ...(state.programTrail ?? []),
              {
                programId: state.programDetailProgramId,
                tab: state.programTab ?? "Feed"
              }
            ]
          }
        : state;
    case "close-program-detail": {
      const parent = action.returnToGame
        ? undefined
        : state.programTrail?.at(-1);
      if (parent)
        return {
          ...state,
          programDetailProgramId: parent.programId,
          programTab: parent.tab,
          programTrail: state.programTrail!.slice(0, -1)
        };
      return {
        ...withoutProgram(state),
        ...state.programBehindGame,
        route: state.programDetailReturnRoute ?? "programs"
      };
    }
    case "set-mode":
      return { ...state, dynastyMode: action.mode, setupNotice: undefined };
    case "set-seed":
      return { ...state, seedDraft: action.seed, setupNotice: undefined };
    case "refresh-universe-preview": {
      const seedError = validateSeed(state.seedDraft);
      return seedError === undefined
        ? {
            ...state,
            previewSeed: state.seedDraft,
            setupNotice:
              "Preview refreshed. No universe was generated and no save was written."
          }
        : { ...state, setupNotice: seedError };
    }
    case "set-program-query":
      return { ...state, programQuery: action.query };
    case "set-conference-filter":
      return { ...state, conferenceFilter: action.conference };
    case "select-program":
      return { ...state, selectedProgramId: action.programId };
    case "select-player":
      return { ...state, selectedPlayerId: action.playerId };
    case "set-player-minutes":
      return {
        ...state,
        rotationMinutes: {
          ...state.rotationMinutes,
          [action.playerId]: action.value
        },
        rotationNotice: undefined
      };
    case "set-rotation-minutes":
      return {
        ...state,
        rotationMinutes: { ...action.minutes },
        rotationNotice: undefined
      };
    case "reset-rotation":
      return {
        ...state,
        rotationMinutes: { ...initialRotationMinutes },
        rotationNotice: "Preview minutes reset. No saved rotation was changed."
      };
    case "validate-rotation": {
      const validation = validateRotation(state.rotationMinutes);
      return {
        ...state,
        rotationNotice: validation.isValid
          ? "Rotation preview is valid. No rotation was saved."
          : "Rotation preview has blocking issues. Correct the marked minutes."
      };
    }
  }
}
