import type { ProgramView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoLeaguePrograms } from "./league-view.js";
import {
  DynastyProgramPicker,
  programPickerNextIndex
} from "./dynasty-program-picker.js";

const programs: ProgramView[] = Array.from({ length: 50 }, (_, index) => {
  const source = demoLeaguePrograms[index % demoLeaguePrograms.length]!;
  return {
    ...source,
    displayName: `${source.displayName} ${index + 1}`,
    id: `picker-program-${String(index + 1).padStart(2, "0")}`
  };
});

describe("first-run dynasty program appointment", () => {
  it("keeps directional program navigation predictable and wrapping", () => {
    expect(programPickerNextIndex("ArrowRight", 2, 4)).toBe(3);
    expect(programPickerNextIndex("ArrowDown", 3, 4)).toBe(0);
    expect(programPickerNextIndex("ArrowLeft", 0, 4)).toBe(3);
    expect(programPickerNextIndex("ArrowUp", 0, 4)).toBe(3);
    expect(programPickerNextIndex("Home", 3, 4)).toBe(0);
    expect(programPickerNextIndex("End", 0, 4)).toBe(3);
  });

  it("presents coach mode as a character-to-program appointment", () => {
    const markup = renderToStaticMarkup(
      <DynastyProgramPicker
        mode="coach"
        onConfirm={vi.fn(async () => undefined)}
        programs={programs}
      />
    );

    expect(markup).toContain("Choose your first program.");
    expect(markup).toContain("Career follows the coach");
    expect(markup).toContain(
      "Start your career as the selected program’s head coach."
    );
    expect(markup).toContain(
      'class="dynasty-program-picker__role-badge">HC</span>'
    );
    expect(markup).toContain("No program selected");
    expect(markup).toContain("Choose a card to complete the appointment");
    expect(markup).toContain("Open program dashboard");
    expect(markup).toContain("Next");
    expect(markup).toContain("Week Dashboard");
    expect(markup).toContain('aria-current="step"');
  });

  it("uses institution identity and the correct AD badge in program mode", () => {
    const markup = renderToStaticMarkup(
      <DynastyProgramPicker
        mode="program"
        onConfirm={vi.fn(async () => undefined)}
        programs={programs}
      />
    );

    expect(markup).toContain("Choose the institution you’ll run.");
    expect(markup).toContain("Control stays with the institution");
    expect(markup).toContain(
      "Staff may change; you continue managing the selected program."
    );
    expect(markup).toContain(
      'class="dynasty-program-picker__role-badge">AD</span>'
    );
    expect(markup).not.toContain(
      'class="dynasty-program-picker__role-badge">HC</span>'
    );
  });

  it("makes the full league reachable by keyboard and search", () => {
    const markup = renderToStaticMarkup(
      <DynastyProgramPicker
        mode="coach"
        onConfirm={vi.fn(async () => undefined)}
        programs={programs}
      />
    );

    expect(markup).toContain('id="dynasty-program-search"');
    expect(markup).toContain('aria-describedby="dynasty-program-picker-help"');
    expect(markup).toContain("<kbd>↑</kbd><kbd>↓</kbd> move");
    expect(markup.match(/data-program-id=/g)).toHaveLength(programs.length);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(1);
    expect(markup.match(/tabindex="-1"/g)).toHaveLength(programs.length - 1);
    expect(markup).not.toContain("showing the first");
  });

  it("keeps real program marks and identity metadata on every visible choice", () => {
    const markup = renderToStaticMarkup(
      <DynastyProgramPicker
        mode="program"
        onConfirm={vi.fn(async () => undefined)}
        programs={programs.slice(0, 2)}
      />
    );

    for (const program of programs.slice(0, 2)) {
      expect(markup).toContain(program.displayName);
      expect(markup).toContain(program.locationName);
      expect(markup).toContain(program.conferenceName);
      expect(markup).toContain(program.arenaName);
      expect(markup).toContain(program.id);
    }
  });
});
