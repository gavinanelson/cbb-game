import { describe, expect, it } from "vitest";
import {
  STARTER_CONFERENCE_COUNT,
  STARTER_PROGRAM_COUNT
} from "@cbb/data-packs/starter-metadata";

import {
  createInitialPreviewState,
  filterPrograms,
  initialRotationMinutes,
  previewReducer,
  starterUniversePreview,
  validateRotation,
  validateSeed
} from "./preview-model.js";

describe("renderer preview interactions", () => {
  it("matches the create-preview totals to the starter generator contract", () => {
    expect(starterUniversePreview).toMatchObject({
      conferenceCount: STARTER_CONFERENCE_COUNT,
      programCount: STARTER_PROGRAM_COUNT
    });
    expect(
      starterUniversePreview.regions.reduce(
        (total, region) => total + region.count,
        0
      )
    ).toBe(STARTER_PROGRAM_COUNT);
  });
  it("starts with a valid 200-minute eligible rotation", () => {
    expect(validateRotation(initialRotationMinutes)).toMatchObject({
      totalMinutes: 200,
      remainingMinutes: 0,
      assignedPlayers: 8,
      isValid: true,
      globalIssues: [],
      playerIssues: {}
    });
  });

  it("blocks ineligible minutes and a limited player over his cap", () => {
    const validation = validateRotation({
      ...initialRotationMinutes,
      "tariq-benton": "29",
      "luca-wynn": "4"
    });

    expect(validation.isValid).toBe(false);
    expect(validation.playerIssues["tariq-benton"]).toContain(
      "Minutes cannot exceed 28 for this player."
    );
    expect(validation.playerIssues["luca-wynn"]).toContain(
      "Ineligible players must have 0 minutes."
    );
    expect(validation.globalIssues).toContain("Remove 5 team minutes.");
  });

  it("rejects partial, negative, and non-whole minute input", () => {
    const validation = validateRotation({
      ...initialRotationMinutes,
      "marcus-cole": "",
      "jalen-okafor": "-1",
      "andres-reyes": "12.5"
    });

    expect(validation.playerIssues["marcus-cole"]).toBeDefined();
    expect(validation.playerIssues["jalen-okafor"]).toBeDefined();
    expect(validation.playerIssues["andres-reyes"]).toBeDefined();
  });

  it("validates the future unsigned 64-bit seed seam", () => {
    expect(validateSeed("8675309")).toBeUndefined();
    expect(validateSeed("18446744073709551615")).toBeUndefined();
    expect(validateSeed("18446744073709551616")).toContain("64-bit");
    expect(validateSeed("-1")).toContain("unsigned");
    expect(validateSeed("fixture")).toContain("whole-number");
  });

  it("filters programs by conference and human-readable fields", () => {
    expect(
      filterPrograms("Foundry Hall", "all").map((program) => program.id)
    ).toEqual(["lakehurst-tech"]);
    expect(
      filterPrograms("", "Atlantic Foundry").map((program) => program.id)
    ).toEqual(["north-harbor", "port-mason"]);
    expect(filterPrograms("missing program", "all")).toEqual([]);
  });

  it("updates preview state without claiming persistence", () => {
    const initial = createInitialPreviewState();
    const coachMode = previewReducer(initial, {
      type: "set-mode",
      mode: "coach"
    });
    const drafted = previewReducer(coachMode, {
      type: "set-seed",
      seed: "42"
    });
    const refreshed = previewReducer(drafted, {
      type: "refresh-universe-preview"
    });
    const navigated = previewReducer(refreshed, {
      type: "navigate",
      route: "rotation"
    });

    expect(refreshed).toMatchObject({
      dynastyMode: "coach",
      previewSeed: "42",
      setupNotice:
        "Preview refreshed. No universe was generated and no save was written."
    });
    expect(navigated.route).toBe("rotation");
  });

  it("opens an exact program dossier and returns to its source route", () => {
    const initial = createInitialPreviewState();
    const dossier = previewReducer(initial, {
      type: "open-program-detail",
      programId: "lakehurst-tech",
      returnRoute: "rankings"
    });
    const returned = previewReducer(dossier, {
      type: "close-program-detail"
    });

    expect(dossier).toMatchObject({
      route: "program-detail",
      programDetailProgramId: "lakehurst-tech",
      programDetailReturnRoute: "rankings"
    });
    expect(returned.route).toBe("rankings");
    expect(returned.programDetailProgramId).toBeUndefined();
    expect(returned.programDetailReturnRoute).toBeUndefined();
  });

  it("reports invalid rotation interaction and resets the fixture", () => {
    const initial = createInitialPreviewState();
    const edited = previewReducer(initial, {
      type: "set-player-minutes",
      playerId: "marcus-cole",
      value: "20"
    });
    const checked = previewReducer(edited, { type: "validate-rotation" });
    const reset = previewReducer(checked, { type: "reset-rotation" });

    expect(checked.rotationNotice).toContain("blocking issues");
    expect(validateRotation(edited.rotationMinutes).remainingMinutes).toBe(14);
    expect(reset.rotationMinutes).toEqual(initialRotationMinutes);
    expect(reset.rotationNotice).toContain("No saved rotation was changed");
  });
});
