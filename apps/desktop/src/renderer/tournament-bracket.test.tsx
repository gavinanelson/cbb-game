import type { ProgramView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoLeaguePrograms } from "./league-view.js";
import {
  buildBracketStructure,
  defaultBracketView,
  TournamentBracketView,
  type TournamentBracket
} from "./tournament-bracket.js";

function makeProgram(index: number): ProgramView {
  const template = demoLeaguePrograms[index % demoLeaguePrograms.length]!;
  return {
    ...template,
    id: `prg_${String(index + 1).padStart(8, "0")}`,
    displayName: `State University ${index + 1}`,
    shortName: `State ${index + 1}`
  };
}

function buildFullNcaaBracket(): {
  activeProgramId: string;
  bracket: TournamentBracket;
  programs: ProgramView[];
} {
  const programs = Array.from({ length: 64 }, (_, index) => makeProgram(index));
  const regionDefs = [
    { id: "east", name: "East" },
    { id: "west", name: "West" },
    { id: "south", name: "South" },
    { id: "midwest", name: "Midwest" }
  ];
  const seedMatchups: Array<[number, number]> = [
    [1, 16],
    [8, 9],
    [5, 12],
    [4, 13],
    [6, 11],
    [3, 14],
    [7, 10],
    [2, 15]
  ];

  const regions: TournamentBracket["regions"] = [];
  const games: TournamentBracket["games"] = [];
  const elite8Winners: Record<string, string> = {};

  regionDefs.forEach((regionDef, regionIdx) => {
    const slice = programs.slice(regionIdx * 16, (regionIdx + 1) * 16);
    regions.push({
      id: regionDef.id,
      name: regionDef.name,
      slots: slice.map((program, idx) => ({
        seed: idx + 1,
        programId: program.id
      }))
    });

    const r64Winners: string[] = [];
    seedMatchups.forEach(([high, low], matchIdx) => {
      const home = slice[high - 1]!;
      const away = slice[low - 1]!;
      r64Winners.push(home.id);
      games.push({
        id: `${regionDef.id}-r64-${matchIdx + 1}`,
        roundId: "round-of-64",
        regionId: regionDef.id,
        slotOrder: matchIdx + 1,
        homeProgramId: home.id,
        awayProgramId: away.id,
        status: "final",
        homeScore: 78 - matchIdx,
        awayScore: 62 + matchIdx,
        winnerProgramId: home.id
      });
    });

    const r32Winners: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const home = r64Winners[i * 2]!;
      const away = r64Winners[i * 2 + 1]!;
      r32Winners.push(home);
      games.push({
        id: `${regionDef.id}-r32-${i + 1}`,
        roundId: "round-of-32",
        regionId: regionDef.id,
        slotOrder: i + 1,
        homeProgramId: home,
        awayProgramId: away,
        status: "final",
        homeScore: 75,
        awayScore: 68,
        winnerProgramId: home
      });
    }

    const s16Winners: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const home = r32Winners[i * 2]!;
      const away = r32Winners[i * 2 + 1]!;
      s16Winners.push(home);
      games.push({
        id: `${regionDef.id}-s16-${i + 1}`,
        roundId: "sweet-16",
        regionId: regionDef.id,
        slotOrder: i + 1,
        homeProgramId: home,
        awayProgramId: away,
        status: "final",
        homeScore: 80,
        awayScore: 72,
        winnerProgramId: home
      });
    }

    elite8Winners[regionDef.id] = s16Winners[0]!;
    games.push({
      id: `${regionDef.id}-e8-1`,
      roundId: "elite-eight",
      regionId: regionDef.id,
      slotOrder: 1,
      homeProgramId: s16Winners[0],
      awayProgramId: s16Winners[1],
      status: "final",
      homeScore: 84,
      awayScore: 79,
      winnerProgramId: s16Winners[0]
    });
  });

  games.push(
    {
      id: "national-ff-1",
      roundId: "final-four",
      slotOrder: 1,
      homeProgramId: elite8Winners["east"],
      awayProgramId: elite8Winners["west"],
      status: "final",
      homeScore: 77,
      awayScore: 73,
      winnerProgramId: elite8Winners["west"]
    },
    {
      id: "national-ff-2",
      roundId: "final-four",
      slotOrder: 2,
      homeProgramId: elite8Winners["south"],
      awayProgramId: elite8Winners["midwest"],
      status: "final",
      homeScore: 71,
      awayScore: 69,
      winnerProgramId: elite8Winners["south"]
    },
    {
      id: "national-championship",
      roundId: "championship",
      slotOrder: 1,
      homeProgramId: elite8Winners["west"],
      awayProgramId: elite8Winners["south"],
      status: "final",
      homeScore: 82,
      awayScore: 76,
      winnerProgramId: elite8Winners["west"]
    }
  );

  // User controls West #1 seed (index 16)
  const activeProgramId = programs[16]!.id;

  return {
    activeProgramId,
    programs,
    bracket: {
      seasonId: "season-2026",
      status: "complete",
      regions,
      rounds: [
        { id: "round-of-64", label: "Round of 64", order: 1 },
        { id: "round-of-32", label: "Round of 32", order: 2 },
        { id: "sweet-16", label: "Sweet 16", order: 3 },
        { id: "elite-eight", label: "Elite Eight", order: 4 },
        { id: "final-four", label: "Final Four", order: 5 },
        { id: "championship", label: "Championship", order: 6 }
      ],
      games
    }
  };
}

describe("visual NCAA-style tournament bracket", () => {
  it("defaults to the controlled program's region and builds branching regional and national trees", () => {
    const { activeProgramId, bracket } = buildFullNcaaBracket();

    expect(defaultBracketView(bracket, activeProgramId)).toBe("region:west");

    const structure = buildBracketStructure(bracket, activeProgramId);
    expect(structure.controlledRegionId).toBe("west");
    expect(
      structure.regionalTrees.get("west")?.treeRounds.map((r) => r.games.length)
    ).toEqual([8, 4, 2, 1]);
    expect(structure.nationalRounds.map((r) => r.games.length)).toEqual([2, 1]);
    expect(structure.championGame?.winnerProgramId).toBe(activeProgramId);
  });

  it("renders a regional branching tree with SVG connector lines, clickable teams, and box score links", () => {
    const { activeProgramId, bracket, programs } = buildFullNcaaBracket();
    const markup = renderToStaticMarkup(
      <TournamentBracketView
        activeProgramId={activeProgramId}
        bracket={bracket}
        onOpenGame={vi.fn()}
        onSelectProgram={vi.fn()}
        programs={programs}
      />
    );

    // Region switcher contains all 4 regions + Final Four + Full Field, with West selected
    expect(markup).toContain("East");
    expect(markup).toContain("West");
    expect(markup).toContain("South");
    expect(markup).toContain("Midwest");
    expect(markup).toContain("Final Four");
    expect(markup).toContain("Full Field");
    expect(markup).toContain(
      'aria-pressed="true" class="tb-switcher__btn is-user-region"'
    );

    // All 4 regional rounds rendered horizontally with 3 SVG connector columns
    expect(markup).toContain("Round of 64");
    expect(markup).toContain("Round of 32");
    expect(markup).toContain("Sweet 16");
    expect(markup).toContain("Elite Eight");
    expect(markup.match(/class="tb-connector-svg"/g)).toHaveLength(3);
    expect(markup).toContain("tb-connector-line--user");

    // User team highlighting and clickable team buttons + Box links only for user games
    expect(markup).toContain("You<span");
    expect(markup).toContain('class="tb-team__button"');
    expect(markup.match(/class="tb-matchup__box"/g)).toHaveLength(4);
    expect(markup).toContain(">Box</button>");
  });

  it("renders the Final Four branching tree with semifinals feeding into Championship and National Champion banner", () => {
    const { activeProgramId, bracket, programs } = buildFullNcaaBracket();
    const markup = renderToStaticMarkup(
      <TournamentBracketView
        activeProgramId={activeProgramId}
        bracket={bracket}
        initialView="final-four"
        onOpenGame={vi.fn()}
        onSelectProgram={vi.fn()}
        programs={programs}
      />
    );

    expect(markup).toContain("Final Four and Championship");
    expect(markup).toContain("Semifinal 1 · East / West");
    expect(markup).toContain("Semifinal 2 · South / Midwest");
    expect(markup).toContain("Championship");
    expect(markup).toContain("National Champion");
    expect(markup).toContain("State University 17");
    expect(markup).toContain("No. 1 seed · Season 2026 · You");
    // Two connector SVGs: Semifinals -> Championship, and Championship -> Champion banner
    expect(markup.match(/class="tb-connector-svg"/g)).toHaveLength(2);
    expect(markup.match(/class="tb-matchup__box"/g)).toHaveLength(2);
  });

  it("renders the Full Field seeded overview with advancement status and clickable teams", () => {
    const { activeProgramId, bracket, programs } = buildFullNcaaBracket();
    const markup = renderToStaticMarkup(
      <TournamentBracketView
        activeProgramId={activeProgramId}
        bracket={bracket}
        initialView="full-field"
        onSelectProgram={vi.fn()}
        programs={programs}
      />
    );

    expect(markup).toContain("Full tournament field");
    expect(markup).toContain("Bracket →");
    expect(markup).toContain('class="tb-field__team-btn"');
    expect(markup).toContain("Champion");
    expect(markup).toContain("Final Four");
  });

  it("separates First Four play-in games into an Opening Round strip above the regional tree", () => {
    const { activeProgramId, bracket, programs } = buildFullNcaaBracket();
    const withPlayIn: TournamentBracket = {
      ...bracket,
      rounds: [
        { id: "first-four", label: "Opening Round", order: 0 },
        ...bracket.rounds
      ],
      games: [
        {
          id: "west-first-four-1",
          roundId: "first-four",
          regionId: "west",
          slotOrder: 1,
          homeProgramId: programs[26]!.id,
          awayProgramId: programs[27]!.id,
          status: "final",
          homeScore: 70,
          awayScore: 66,
          winnerProgramId: programs[26]!.id
        },
        ...bracket.games
      ]
    };

    const markup = renderToStaticMarkup(
      <TournamentBracketView
        activeProgramId={activeProgramId}
        bracket={withPlayIn}
        onSelectProgram={vi.fn()}
        programs={programs}
      />
    );

    expect(markup).toContain("Opening Round · West");
    expect(markup).toContain("Play-in matchups");
    expect(markup.match(/class="tb-connector-svg"/g)).toHaveLength(3);
  });

  it("handles a field with no scheduled games gracefully", () => {
    const { activeProgramId, bracket, programs } = buildFullNcaaBracket();
    const emptyGamesBracket: TournamentBracket = {
      ...bracket,
      status: "notStarted",
      games: []
    };

    expect(defaultBracketView(emptyGamesBracket, activeProgramId)).toBe(
      "full-field"
    );

    const markup = renderToStaticMarkup(
      <TournamentBracketView
        activeProgramId={activeProgramId}
        bracket={emptyGamesBracket}
        programs={programs}
      />
    );

    expect(markup).toContain("Full tournament field");
    expect(markup).toContain("No bracket games published");
  });
});
