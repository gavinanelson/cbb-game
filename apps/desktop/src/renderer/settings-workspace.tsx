import { useEffect, useState, type ComponentProps } from "react";

import {
  applyCoachPreferences,
  loadCoachPreferences,
  saveCoachPreferences,
  type CoachPreferences,
  type SettingsWorkspaceTab
} from "./coach-preferences.js";
import { EditorPackSettingsView } from "./editor-pack-settings-view.js";
import { RecoverySettingsView } from "./recovery-settings-view.js";

const SETTINGS_TABS: ReadonlyArray<{
  id: SettingsWorkspaceTab;
  label: string;
}> = [
  { id: "game", label: "Game" },
  { id: "accessibility", label: "Accessibility" },
  { id: "data-packs", label: "Data Packs" },
  { id: "recovery", label: "Save & Recovery" }
];

function PreferenceSelect({
  description,
  id,
  label,
  onChange,
  options,
  value
}: {
  description: string;
  id: string;
  label: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ label: string; value: string }>;
  value: string;
}): React.JSX.Element {
  return (
    <label className="settings-preference" htmlFor={id}>
      <span>
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
      <select
        id={id}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function GamePreferencesPanel({
  onChange,
  preferences
}: {
  onChange: (next: CoachPreferences) => void;
  preferences: CoachPreferences;
}): React.JSX.Element {
  return (
    <section
      aria-labelledby="game-preferences-title"
      className="settings-section settings-section--preferences"
    >
      <header className="settings-section__header">
        <div>
          <span className="section-kicker">Coach workflow</span>
          <h2 id="game-preferences-title">Season experience</h2>
          <p>
            Set how the office opens. Simulation rules and results remain
            attached to this dynasty save.
          </p>
        </div>
        <span className="settings-saved-state">Saved on this device</span>
      </header>
      <div className="settings-preference-list">
        <PreferenceSelect
          description="Choose whether Home / Inbox opens on unread updates or the complete inbox."
          id="settings-inbox-default"
          label="Inbox starts with"
          onChange={(value) =>
            onChange({
              ...preferences,
              inboxDefault: value === "all" ? "all" : "unread"
            })
          }
          options={[
            { label: "Unread events", value: "unread" },
            { label: "All events", value: "all" }
          ]}
          value={preferences.inboxDefault}
        />
        <label className="settings-preference" htmlFor="remember-settings-tab">
          <span>
            <strong>Resume the last settings section</strong>
            <small>
              Return to the section you were using instead of always opening
              Save & Recovery.
            </small>
          </span>
          <input
            checked={preferences.rememberSettingsTab}
            id="remember-settings-tab"
            onChange={(event) =>
              onChange({
                ...preferences,
                rememberSettingsTab: event.currentTarget.checked
              })
            }
            type="checkbox"
          />
        </label>
      </div>
    </section>
  );
}

function AccessibilityPanel({
  onChange,
  preferences
}: {
  onChange: (next: CoachPreferences) => void;
  preferences: CoachPreferences;
}): React.JSX.Element {
  return (
    <section
      aria-labelledby="accessibility-preferences-title"
      className="settings-section settings-section--preferences"
    >
      <header className="settings-section__header">
        <div>
          <span className="section-kicker">Display & motion</span>
          <h2 id="accessibility-preferences-title">Accessibility</h2>
          <p>
            These changes apply immediately across the coaching office and are
            saved on this device.
          </p>
        </div>
        <span className="settings-saved-state">Applied now</span>
      </header>
      <div className="settings-preference-list">
        <PreferenceSelect
          description="Increase the base interface type without browser zoom."
          id="settings-text-size"
          label="Text size"
          onChange={(value) =>
            onChange({
              ...preferences,
              textSize: value === "large" ? "large" : "standard"
            })
          }
          options={[
            { label: "Standard", value: "standard" },
            { label: "Large", value: "large" }
          ]}
          value={preferences.textSize}
        />
        <PreferenceSelect
          description="Reduce panel and table spacing while preserving touch targets."
          id="settings-density"
          label="Information density"
          onChange={(value) =>
            onChange({
              ...preferences,
              density: value === "compact" ? "compact" : "standard"
            })
          }
          options={[
            { label: "Standard", value: "standard" },
            { label: "Compact", value: "compact" }
          ]}
          value={preferences.density}
        />
        <PreferenceSelect
          description="Strengthen text and divider contrast throughout the application."
          id="settings-contrast"
          label="Contrast"
          onChange={(value) =>
            onChange({
              ...preferences,
              contrast: value === "high" ? "high" : "standard"
            })
          }
          options={[
            { label: "Standard", value: "standard" },
            { label: "High", value: "high" }
          ]}
          value={preferences.contrast}
        />
        <PreferenceSelect
          description="Suppress interface transitions in addition to system-level reduced-motion support."
          id="settings-motion"
          label="Motion"
          onChange={(value) =>
            onChange({
              ...preferences,
              motion: value === "reduced" ? "reduced" : "system"
            })
          }
          options={[
            { label: "Follow system", value: "system" },
            { label: "Reduce motion", value: "reduced" }
          ]}
          value={preferences.motion}
        />
      </div>
    </section>
  );
}

export function SettingsWorkspace({
  editorPackProps,
  recoveryProps
}: {
  editorPackProps: ComponentProps<typeof EditorPackSettingsView>;
  recoveryProps: ComponentProps<typeof RecoverySettingsView>;
}): React.JSX.Element {
  const [preferences, setPreferences] = useState(loadCoachPreferences);
  const [activeTab, setActiveTab] = useState<SettingsWorkspaceTab>(() =>
    preferences.rememberSettingsTab ? preferences.lastSettingsTab : "recovery"
  );

  useEffect(() => {
    applyCoachPreferences(preferences);
  }, [preferences]);

  function commitPreferences(next: CoachPreferences): void {
    setPreferences(next);
    applyCoachPreferences(next);
    saveCoachPreferences(next);
  }

  function chooseTab(tab: SettingsWorkspaceTab): void {
    setActiveTab(tab);
    if (preferences.rememberSettingsTab) {
      commitPreferences({ ...preferences, lastSettingsTab: tab });
    }
  }

  return (
    <div className="settings-workspace">
      <nav
        aria-label="Settings sections"
        className="settings-tabs"
        role="tablist"
      >
        {SETTINGS_TABS.map((tab) => (
          <button
            aria-controls={`settings-panel-${tab.id}`}
            aria-selected={activeTab === tab.id}
            id={`settings-tab-${tab.id}`}
            key={tab.id}
            onClick={() => chooseTab(tab.id)}
            role="tab"
            tabIndex={activeTab === tab.id ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <div
        aria-labelledby={`settings-tab-${activeTab}`}
        className="settings-workspace__panel"
        id={`settings-panel-${activeTab}`}
        role="tabpanel"
      >
        {activeTab === "game" && (
          <GamePreferencesPanel
            onChange={commitPreferences}
            preferences={preferences}
          />
        )}
        {activeTab === "accessibility" && (
          <AccessibilityPanel
            onChange={commitPreferences}
            preferences={preferences}
          />
        )}
        {activeTab === "data-packs" && (
          <div className="settings-embedded-view settings-embedded-view--packs">
            <EditorPackSettingsView {...editorPackProps} />
          </div>
        )}
        {activeTab === "recovery" && (
          <div className="settings-embedded-view settings-embedded-view--recovery">
            <RecoverySettingsView {...recoveryProps} />
          </div>
        )}
      </div>
    </div>
  );
}
