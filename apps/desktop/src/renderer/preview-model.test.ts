import { describe, expect, it } from "vitest";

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
  it("summarizes 2026–27 Division I membership", () => {
    expect(starterUniversePreview).toMatchObject({
      conferenceCount: 32,
      programCount: 365
    });
    expect(
      starterUniversePreview.regions.reduce(
        (total, region) => total + region.count,
        0
      )
    ).toBe(365);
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

  it("returns through an opponent to the game and its original program schedule", () => {
    const schedule = previewReducer(createInitialPreviewState(), {
      type: "open-program-detail",
      programId: "a",
      returnRoute: "standings",
      tab: "Schedule"
    });
    const game = previewReducer(schedule, {
      type: "navigate",
      route: "live-game"
    });
    const opponent = previewReducer(game, {
      type: "open-program-detail",
      programId: "b",
      returnRoute: "live-game"
    });
    expect(opponent).toMatchObject({
      programTab: "Feed",
      programDetailProgramId: "b",
      route: "program-detail"
    });
    const roster = previewReducer(opponent, {
      type: "program-tab",
      tab: "Players"
    });
    expect(previewReducer(roster, { type: "close-program-detail" })).toEqual(
      game
    );
    const nextGame = previewReducer(opponent, {
      type: "navigate",
      route: "live-game"
    });
    const back = previewReducer(nextGame, {
      type: "navigate",
      route: "program-detail"
    });
    expect(back.programDetailProgramId).toBe("b");
    expect(previewReducer(back, { type: "close-program-detail" }).route).toBe(
      "standings"
    );
  });

  it("can return directly to the original final or follow a different result without a loop", () => {
    const game = previewReducer(createInitialPreviewState(), {
      type: "navigate",
      route: "live-game"
    });
    const team = previewReducer(game, {
      type: "open-program-detail",
      programId: "a",
      returnRoute: "live-game"
    });
    const rival = previewReducer(team, {
      type: "scout-opponent",
      programId: "b"
    });
    expect(
      previewReducer(rival, {
        type: "close-program-detail",
        returnToGame: true
      })
    ).toEqual(game);
    const other = previewReducer(team, {
      type: "navigate",
      route: "live-game",
      replacedGameSource: "schedule"
    });
    expect(other.programDetailReturnRoute).toBe("schedule");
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
