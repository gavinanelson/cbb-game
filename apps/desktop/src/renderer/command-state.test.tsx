import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState
} from "./command-state.js";
import { programPickerNextIndex } from "./dynasty-program-picker.js";
import { liveGameCommandState } from "./live-game-view.js";
import { recruitingCommandState } from "./recruiting-view.js";

describe("connected command state system", () => {
  it("announces pending, saved, and failed commands with stable semantics", () => {
    const pending = renderToStaticMarkup(
      <CommandStatus
        message="Committing the authoritative rotation."
        state="pending"
      />
    );
    const saved = renderToStaticMarkup(
      <CommandStatus message="Rotation committed." state="saved" />
    );
    const error = renderToStaticMarkup(
      <CommandStatus message="The prior save is unchanged." state="error" />
    );

    expect(pending).toContain('aria-busy="true"');
    expect(pending).toContain('data-command-state="pending"');
    expect(pending).toContain('role="status"');
    expect(saved).toContain('data-command-state="saved"');
    expect(saved).toContain("Saved");
    expect(error).toContain('aria-live="assertive"');
    expect(error).toContain('role="alert"');
  });

  it("uses one actionable route-state contract for loading, empty, and error", () => {
    const loading = renderToStaticMarkup(
      <RouteState
        kicker="Dynasty authority"
        message="Loading authoritative data."
        state="loading"
        title="Loading dynasty"
      />
    );
    const empty = renderToStaticMarkup(
      <RouteState
        actions={<button type="button">Create dynasty</button>}
        kicker="Dynasty authority"
        message="No save exists."
        state="empty"
        title="No dynasty save exists"
      />
    );
    const error = renderToStaticMarkup(
      <RouteState
        kicker="Dynasty authority"
        message="The prior save is unchanged."
        state="error"
        title="Dynasty unavailable"
      />
    );

    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('data-route-state="loading"');
    expect(empty).toContain('data-route-state="empty"');
    expect(empty).toContain("Create dynasty");
    expect(error).toContain('data-route-state="error"');
    expect(error).toContain('role="alert"');
  });

  it("renders destructive confirmation as a labelled modal alert dialog", () => {
    const markup = renderToStaticMarkup(
      <CommandConfirmationDialog
        confirmLabel="Discard session"
        description="The unfinished session will not be saved."
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        subject="live-game-session"
        title="Discard this live game session?"
      />
    );

    expect(markup).toContain('role="alertdialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('data-command-confirmation="live-game-session"');
    expect(markup).toContain("Keep current state");
    expect(markup).toContain("Discard session");
  });

  it("maps connected domain messages to the shared state vocabulary", () => {
    expect(recruitingCommandState("busy", "Adding to board…")).toBe("pending");
    expect(
      recruitingCommandState(
        "ready",
        "Recruiting cycle initialized and checkpointed."
      )
    ).toBe("saved");
    expect(
      recruitingCommandState("ready", "Offer locked; save unchanged.")
    ).toBe("warning");
    expect(
      liveGameCommandState({
        status: "error",
        mode: "liveCoach",
        events: [],
        message: "Command failed."
      })
    ).toBe("error");
  });

  it("keeps the program appointment grid to one roving keyboard stop", () => {
    expect(programPickerNextIndex("ArrowRight", 2, 4)).toBe(3);
    expect(programPickerNextIndex("ArrowDown", 3, 4)).toBe(0);
    expect(programPickerNextIndex("ArrowLeft", 0, 4)).toBe(3);
    expect(programPickerNextIndex("Home", 3, 4)).toBe(0);
    expect(programPickerNextIndex("End", 0, 4)).toBe(3);
  });
});
