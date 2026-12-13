import { describe, expect, it } from "vitest";

import {
  PROGRAM_MARK_FAMILIES,
  generateProgramMarkSvg,
  validateProgramMarkSvg,
  type ProgramMarkIdentity
} from "./index.js";

const identity: ProgramMarkIdentity = {
  programId: "prg_00000001",
  locationName: "Signal Coast",
  codeMark: "SC",
  primaryColor: "#18324A",
  secondaryColor: "#F7D77A",
  assetPath: "assets/logos/signal-coast.svg"
};

function validSvg(): string {
  return generateProgramMarkSvg(identity);
}

describe("production program-mark SVG validation", () => {
  it("accepts a deterministic, accessible mark in a known family", () => {
    const first = validSvg();
    const repeated = validSvg();
    const analysis = validateProgramMarkSvg(identity, first);

    expect(repeated).toBe(first);
    expect(PROGRAM_MARK_FAMILIES).toContain(analysis.family);
    expect(analysis.colors).toEqual(["#18324A", "#F7D77A"]);
    expect(analysis.minimumStrokeWidth).toBeGreaterThanOrEqual(4);
    expect(analysis.minimumFontSize).toBeGreaterThanOrEqual(32);
    expect(first).toContain("<title ");
    expect(first).toContain("<desc ");
    expect(first).not.toMatch(/place(?:holder)/i);
  });

  it.each([
    [
      "script",
      (svg: string) => svg.replace("</svg>", "<script>bad()</script></svg>")
    ],
    [
      "event handler",
      (svg: string) => svg.replace("<svg ", '<svg onload="bad()" ')
    ],
    [
      "external URL",
      (svg: string) =>
        svg.replace("</svg>", '<a href="https://example.invalid">bad</a></svg>')
    ],
    [
      "embedded raster",
      (svg: string) =>
        svg.replace(
          "</svg>",
          '<image href="data:image/png;base64,AAAA"/></svg>'
        )
    ]
  ])("rejects %s content", (_label, mutate) => {
    expect(() => validateProgramMarkSvg(identity, mutate(validSvg()))).toThrow(
      /executable|embedded|external/
    );
  });

  it("rejects traversal in the declared asset path", () => {
    expect(() =>
      validateProgramMarkSvg(
        { ...identity, assetPath: "assets/../signal-coast.svg" },
        validSvg()
      )
    ).toThrow();
  });

  it("rejects duplicate XML IDs", () => {
    const svg = validSvg();
    const titleId = svg.match(/<title id="([^"]+)"/)![1]!;
    const duplicate = svg.replace(/<desc id="[^"]+"/, `<desc id="${titleId}"`);

    expect(() => validateProgramMarkSvg(identity, duplicate)).toThrow(
      /duplicate XML IDs/
    );
  });

  it("rejects undeclared and inaccessible colors", () => {
    expect(() =>
      validateProgramMarkSvg(
        identity,
        validSvg().replace(identity.secondaryColor, "#FF00FF")
      )
    ).toThrow(/two declared program colors/);

    expect(() =>
      generateProgramMarkSvg({
        ...identity,
        primaryColor: "#777777",
        secondaryColor: "#888888"
      })
    ).toThrow(/separate from each other/);
  });

  it("rejects small lettering, fine strokes, and unknown geometry", () => {
    expect(() =>
      validateProgramMarkSvg(
        identity,
        validSvg().replace(/font-size="[0-9]+"/, 'font-size="12"')
      )
    ).toThrow(/lettering is too small/);
    expect(() =>
      validateProgramMarkSvg(
        identity,
        validSvg().replace(/stroke-width="[0-9]+"/, 'stroke-width="1"')
      )
    ).toThrow(/strokes are too fine/);
    expect(() =>
      validateProgramMarkSvg(
        identity,
        validSvg().replace("</svg>", "<filter></filter></svg>")
      )
    ).toThrow(/unsupported/);
  });
});
