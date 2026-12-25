import type { ProgramView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  filterProgramDirectory,
  programDirectoryConferences,
  ProgramDirectoryView
} from "./program-directory-view.js";

function programFixture(index: number): ProgramView {
  const conferenceIndex = index % 4;
  const sequence = String(index + 1).padStart(8, "0");
  return {
    id: `prg_${sequence}`,
    locationName: `City ${index + 1}`,
    displayName: index === 1 ? "Copper Bay" : `College ${index + 1}`,
    shortName: index === 1 ? "Copper Bay" : `C${index + 1}`,
    conferenceId: `cnf_0000000${conferenceIndex + 1}`,
    conferenceName: [
      "Aster Circuit",
      "Coastal League",
      "Great Plains",
      "Western Range"
    ][conferenceIndex]!,
    arenaId: `arn_${sequence}`,
    arenaName: index === 1 ? "Copper Bay Pavilion" : `Fieldhouse ${index + 1}`,
    arenaLocation:
      index === 1 ? "Copper Bay, Maine" : `City ${index + 1}, State`,
    arenaCapacity: 7_500 + index * 25,
    primaryColor: index === 1 ? "#3b1f50" : "#17334a",
    secondaryColor: index === 1 ? "#f1d5a5" : "#d7e4ef",
    rosterCount: 13 + (index % 3)
  };
}

const allPrograms = Array.from({ length: 364 }, (_, index) =>
  programFixture(index)
);

function occurrences(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0;
}

describe("authoritative program directory", () => {
  it("renders every real program field and clearly marks the controlled row", () => {
    const markup = renderToStaticMarkup(
      <ProgramDirectoryView
        activeProgramId="prg_00000002"
        onSelectProgram={vi.fn()}
        programs={allPrograms}
      />
    );

    expect(markup).toContain("National program directory");
    expect(markup).toContain("<strong>364</strong><span>programs</span>");
    expect(markup).toContain("Copper Bay controlled");
    expect(markup).toContain("Copper Bay Pavilion");
    expect(markup).toContain("Copper Bay, Maine");
    expect(markup).toContain("7,525");
    expect(markup).toContain("14 players");
    expect(markup).toContain("Coastal League");
    expect(markup).toContain('class="program-directory__ledger"');
    expect(markup).toContain("<span>Capacity</span>");
    expect(markup).toContain("<span>Roster</span>");
    expect(markup).not.toContain("#3B1F50");
    expect(markup).not.toContain("#F1D5A5");
    expect(markup).toContain('data-program-id="prg_00000002"');
    expect(markup).toContain('data-controlled-program="true"');
    expect(markup).toContain('aria-label="Copper Bay is your team"');
    expect(markup).toContain('aria-label="Open Copper Bay program"');
    expect(occurrences(markup, /data-program-id=/g)).toBe(364);
    expect(occurrences(markup, /data-controlled-program="true"/g)).toBe(1);
    expect(occurrences(markup, /type="button"/g)).toBe(364);
    expect(markup.toLocaleLowerCase("en-US")).not.toContain("fixture");
    expect(markup.toLocaleLowerCase("en-US")).not.toContain("preview");
  });

  it("exposes labelled, live-updating search and conference controls", () => {
    const markup = renderToStaticMarkup(
      <ProgramDirectoryView programs={allPrograms} />
    );

    expect(markup).toContain(">Search programs</label>");
    expect(markup).toContain('type="search"');
    expect(markup).toContain(">Conference</label>");
    expect(markup).toContain(">All conferences (364)</option>");
    expect(markup).toContain("Aster Circuit (91)");
    expect(markup).toContain("Coastal League (91)");
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("Showing 364 of 364 programs");
    expect(markup).toContain('<ul aria-label="Programs"');
  });

  it("searches identity, conference, location, and arena fields before intersecting conference", () => {
    expect(
      filterProgramDirectory(allPrograms, {
        conferenceId: "",
        query: "copper bay pavilion"
      }).map((program) => program.id)
    ).toEqual(["prg_00000002"]);
    expect(
      filterProgramDirectory(allPrograms, {
        conferenceId: "cnf_00000002",
        query: "maine"
      }).map((program) => program.id)
    ).toEqual(["prg_00000002"]);
    expect(
      filterProgramDirectory(allPrograms, {
        conferenceId: "cnf_00000001",
        query: "maine"
      })
    ).toEqual([]);
    expect(
      filterProgramDirectory(allPrograms, {
        conferenceId: "",
        query: "great plains"
      })
    ).toHaveLength(91);
  });

  it("builds stable conference options and handles a missing universe", () => {
    expect(programDirectoryConferences(allPrograms)).toEqual([
      { id: "cnf_00000001", name: "Aster Circuit", programCount: 91 },
      { id: "cnf_00000002", name: "Coastal League", programCount: 91 },
      { id: "cnf_00000003", name: "Great Plains", programCount: 91 },
      { id: "cnf_00000004", name: "Western Range", programCount: 91 }
    ]);

    const markup = renderToStaticMarkup(
      <ProgramDirectoryView activeProgramId="prg_00000002" programs={[]} />
    );
    expect(markup).toContain("No programs are available.");
    expect(markup).toContain("Showing 0 of 0 programs");
    expect(markup).not.toContain('aria-label="Programs"');
  });

  it("displays prestige stars and exposes prestige sorting when prestige data is supplied", () => {
    const sample = allPrograms.slice(0, 3);
    const markup = renderToStaticMarkup(
      <ProgramDirectoryView
        prestigeByProgramId={{
          [sample[0]!.id]: 910,
          [sample[1]!.id]: 820,
          [sample[2]!.id]: 460
        }}
        programs={sample}
      />
    );

    expect(markup).toContain("5.0★");
    expect(markup).toContain("5.0★ · Blue Blood");
    expect(markup).toContain("4.5★");
    expect(markup).toContain("4.5★ · National Power");
    expect(markup).toContain("2.5★");
    expect(markup).toContain('<option value="prestige">Prestige</option>');
  });
});
