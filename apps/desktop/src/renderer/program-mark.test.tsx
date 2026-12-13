import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  DIVISION_ONE,
  PROGRAM_MARK_CATALOG,
  PROGRAM_MARK_ASSET_SET_SHA256
} from "./generated/program-mark-catalog.js";
import {
  ConferenceMark,
  divisionOneSchool,
  ProgramMark,
  programMarkAssetUrl,
  programMonogram,
  resolveProgramMark
} from "./program-mark.js";

describe("runtime program marks", () => {
  it("resolves real logos across the entire league and rejects mismatched conferences", () => {
    const schools = Object.entries(DIVISION_ONE);
    expect(schools).toHaveLength(365);
    for (const [id, details] of schools) {
      for (const name of details.slice(0, 2)) {
        expect(programMarkAssetUrl(id, name)).toMatch(
          `division-one/${Number(id.slice(4))}.png`
        );
      }
    }
    expect(
      renderToStaticMarkup(
        <ConferenceMark conferenceId="cnf_20260025" name="SEC" />
      )
    ).toContain("division-one/sec.png");
    expect(
      renderToStaticMarkup(
        <ConferenceMark conferenceId="cnf_20260025" name="ACC" />
      )
    ).toBe("");
  });
  it("keeps SEC identities distinct from old saves sharing their numeric IDs", () => {
    expect(divisionOneSchool("prg_00000002", "Auburn Tigers")).toMatchObject({
      abbreviation: "AUB",
      coach: "Steven Pearl"
    });
    expect(divisionOneSchool("prg_00000333", "Alabama")).toMatchObject({
      coach: "Nate Oats"
    });
    expect(divisionOneSchool("prg_00000002", "Alder Bay")).toBeUndefined();
  });
  it("keeps the exact-name fallback catalog complete and collision-free", () => {
    const entries = Object.values(PROGRAM_MARK_CATALOG);
    expect(entries).toHaveLength(364);
    expect(
      new Set(
        entries.map((entry) =>
          entry.displayName
            .trim()
            .replaceAll(/\s+/g, " ")
            .toLocaleLowerCase("en-US")
        )
      ).size
    ).toBe(entries.length);
    expect(PROGRAM_MARK_ASSET_SET_SHA256).toBe(
      "9f33b8232d79deeb2843c3b98f97e4680c3e6260f98571a09e64dd448d68ad40"
    );
  });

  it("resolves a validated generated asset by matching stable identity", () => {
    const mark = resolveProgramMark("prg_00000001", "Cedar Point");
    expect(mark).toMatchObject({
      digest:
        "fe6a6ab6c6c9b26d4c7a0e581216040f9d14a23887eedc2295ba548613b778d6",
      displayName: "Cedar Point",
      monogram: "CP"
    });
    expect(programMarkAssetUrl("prg_00000001", "Cedar Point")).toMatch(
      /program-marks\/[0-9a-f]{64}\.svg$/
    );
  });

  it("uses the unique generated name when seeded world IDs are shuffled", () => {
    expect(resolveProgramMark("prg_00000001", "Hazel Bend")).toMatchObject({
      displayName: "Hazel Bend",
      monogram: "HB"
    });
  });

  it("never constructs an asset URL for preview-only or malformed identities", () => {
    expect(programMarkAssetUrl("../../escape", "North Harbor")).toBeUndefined();
    expect(programMarkAssetUrl("prg_00000016", "North Harbor")).toBeUndefined();
    expect(programMonogram("North Harbor")).toBe("NH");
    expect(programMonogram("", "<svg>")).toBe("CB");
  });

  it("renders accessible image and monogram semantics without SVG injection", () => {
    const asset = renderToStaticMarkup(
      <ProgramMark displayName="Cedar Point" programId="prg_00000001" />
    );
    const fallback = renderToStaticMarkup(
      <ProgramMark
        decorative
        displayName={'North Harbor"><script>alert(1)</script>'}
        monogram="NH"
        programId="preview-only"
      />
    );

    expect(asset).toContain('alt="Cedar Point program mark"');
    expect(asset).toContain('data-program-mark-status="asset"');
    expect(asset).not.toContain("<svg");
    expect(asset).not.toContain("dangerouslySetInnerHTML");
    expect(fallback).toContain('data-program-mark-status="monogram"');
    expect(fallback).toContain('aria-hidden="true"');
    expect(fallback).not.toContain("<script>");
  });
});
