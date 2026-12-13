import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  App,
  LiveGameSkeletonView,
  MyTeamView,
  ProgramsView,
  RosterView,
  RotationView
} from "./App.js";
import { RecruitingView as RecruitingSkeletonView } from "./recruiting-view.js";
import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState
} from "./command-state.js";
import { createInitialPreviewState } from "./preview-model.js";

function occurrences(markup: string, pattern: RegExp): number {
  return markup.match(pattern)?.length ?? 0;
}

describe("renderer accessibility contract", () => {
  it("uses announced connected states and labelled destructive confirmation", () => {
    const markup = [
      renderToStaticMarkup(
        <RouteState
          kicker="Dynasty authority"
          message="Loading the authoritative save."
          state="loading"
          title="Loading dynasty"
        />
      ),
      renderToStaticMarkup(
        <CommandStatus message="Rotation committed." state="saved" />
      ),
      renderToStaticMarkup(
        <CommandStatus
          message="The previous save remains unchanged."
          state="error"
        />
      ),
      renderToStaticMarkup(
        <CommandConfirmationDialog
          confirmLabel="Discard session"
          description="The unfinished session will not be saved."
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
          subject="live-game-session"
          title="Discard this live game session?"
        />
      )
    ].join("");

    expect(markup).toContain('data-route-state="loading"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('data-command-state="saved"');
    expect(markup).toContain('aria-live="assertive"');
    expect(markup).toContain('role="alertdialog"');
    expect(markup).toContain('aria-modal="true"');
  });

  it("exposes one primary heading, skip navigation, landmarks, and a named tab panel", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(occurrences(markup, /<h1\b/g)).toBe(1);
    expect(markup).toContain(
      '<a class="skip-link" href="#main-workspace">Skip to main workspace</a>'
    );
    expect(markup).toContain(
      '<aside aria-label="Application navigation" class="command-rail">'
    );
    expect(markup).toContain(
      '<main class="workboard" id="main-workspace" tabindex="-1">'
    );
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tab" tabindex="0"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain(
      'aria-labelledby="week-dashboard-tab-today" class="route-tabpanel" id="week-dashboard-tabpanel" role="tabpanel"'
    );
    expect(markup).not.toContain('aria-label="Current dynasty task"');
    expect(markup).not.toContain('class="possession-ribbon');
  });

  it("does not announce fabricated sidebar notifications without authority", () => {
    const markup = renderToStaticMarkup(<App />);
    const primaryNavigation =
      markup.match(/<nav aria-label="Primary">[\s\S]*?<\/nav>/)?.[0] ?? "";

    expect(primaryNavigation).toContain('aria-label="Home"');
    expect(primaryNavigation).not.toContain('aria-label="Inbox"');
    expect(primaryNavigation).toContain('aria-label="Recruiting"');
    expect(primaryNavigation).toContain('aria-label="Team"');
    expect(primaryNavigation).not.toContain('aria-label="Rotation"');
    expect(primaryNavigation).not.toContain('aria-label="Game Plan"');
    expect(primaryNavigation).toContain('aria-label="Program"');
    expect(primaryNavigation).toContain('aria-label="League"');
    expect(primaryNavigation).toContain('aria-label="History"');
    expect(primaryNavigation).not.toContain('aria-label="Records"');
    expect(primaryNavigation).toContain('aria-label="Settings"');
    expect(occurrences(primaryNavigation, /<button\b/g)).toBe(7);
    expect(primaryNavigation).not.toContain("notification");
    expect(primaryNavigation).not.toContain('class="notification-badge');
    expect(primaryNavigation).toContain('title="Home"');
  });

  it("keeps the roster comparison ledger and read-only assignments accessible without opening a profile", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "my-team" as const
    };
    const markup = renderToStaticMarkup(
      <MyTeamView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain('<table aria-labelledby="roster-ledger-title"');
    expect(markup).toContain('<caption class="sr-only">');
    expect(markup).toContain('scope="col"');
    expect(markup).toContain('scope="row"');
    expect(markup).not.toContain('type="range"');
    expect(markup).toContain('aria-label="Marcus Cole, 34 assigned minutes"');
    expect(markup).toContain("200/200");
    expect(markup).toContain('aria-controls="player-detail-drawer"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Open Rotation editor");
    expect(markup).not.toContain('id="player-detail-drawer"');
  });

  it("gives every synchronously rendered data table a caption and scoped headers", () => {
    const state = createInitialPreviewState();
    const markup = [
      renderToStaticMarkup(<MyTeamView dispatch={vi.fn()} state={state} />),
      renderToStaticMarkup(<RecruitingSkeletonView />),
      renderToStaticMarkup(<ProgramsView dispatch={vi.fn()} state={state} />),
      renderToStaticMarkup(<RosterView dispatch={vi.fn()} state={state} />),
      renderToStaticMarkup(<RotationView dispatch={vi.fn()} state={state} />)
    ].join("");

    expect(occurrences(markup, /<table\b/g)).toBe(3);
    expect(occurrences(markup, /<caption\b/g)).toBe(3);
    expect(occurrences(markup, /scope="col"/g)).toBeGreaterThanOrEqual(16);
    expect(occurrences(markup, /scope="row"/g)).toBeGreaterThan(10);
  });

  it("keeps rotation sliders keyboard-usable and selection linked to its inspector", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "rotation" as const,
      selectedPlayerId: "tariq-benton"
    };
    const markup = renderToStaticMarkup(
      <RotationView dispatch={vi.fn()} state={state} />
    );

    expect(markup).not.toContain("<table");
    expect(markup.match(/type="range"/g)).toHaveLength(8);
    expect(markup).toContain('aria-label="Minutes for Marcus Cole"');
    expect(markup).toContain('aria-valuetext="34 minutes"');
    expect(markup).toContain(
      'aria-label="200 of 200 total minutes; 144 minutes assigned to starters"'
    );
    expect(markup).toContain('aria-labelledby="rotation-starting-five-title"');
    expect(markup).toContain('aria-labelledby="rotation-bench-title"');
    expect(markup).toContain('aria-labelledby="rotation-backups-title"');
    expect(markup).toContain('aria-labelledby="rotation-development-title"');
    expect(markup).toContain('aria-controls="rotation-player-inspector"');
    expect(markup).toContain(
      'aria-labelledby="rotation-player-inspector-title"'
    );
    expect(markup).toContain('id="rotation-player-inspector"');
    expect(markup).toContain('role="region"');
    expect(markup).toContain('aria-current="true"');
    expect(markup).not.toContain("aria-pressed");
  });

  it("labels live-game choices, score updates, and the visual shot surface", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        dueGameId="game-1"
        runtime={{
          events: [],
          message: "Ready for a mode selection.",
          mode: "liveCoach",
          status: "idle"
        }}
      />
    );
    const previewMarkup = renderToStaticMarkup(<LiveGameSkeletonView />);

    expect(markup).toContain("<fieldset");
    expect(markup).toContain("<legend>Choose your game experience</legend>");
    expect(markup).toContain('name="live-game-mode"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('role="status"');
    expect(previewMarkup).toContain('role="img"');
    expect(previewMarkup).toContain(
      "Static half-court preview with North Harbor and Lakehurst Tech"
    );
  });
});
