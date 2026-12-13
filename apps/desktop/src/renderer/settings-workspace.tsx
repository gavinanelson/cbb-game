import { useEffect, useState, type ComponentProps } from "react";

import {
  accentForDisplay,
  applyCoachPreferences,
  DEFAULT_ACCENT,
  loadCoachPreferences,
  parseAccent,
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

const ACCENTS = [
  ["Basketball orange (default)", DEFAULT_ACCENT],
  ["Court gold", "#FFD464"],
  ["Green", "#65D9A3"],
  ["Blue", "#77B9FF"],
  ["Purple", "#C5A0FF"],
  ["Varsity red", "#FF7979"]
] as const;

function AccentPreference({
  value,
  onChange
}: {
  value: string;
  onChange: (color: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(value);
  const [showError, setShowError] = useState(false);
  const displayed = accentForDisplay(value);

  function choose(color: string): void {
    setDraft(color);
    setShowError(false);
    if (color !== value) onChange(color);
  }

  return (
    <div
      className="settings-preference settings-accent"
      role="group"
      aria-labelledby="accent-title"
    >
      <span>
        <strong id="accent-title">Accent color</strong>
        <small>Highlights active tabs, menu selections and text actions.</small>
      </span>
      <div className="settings-accent__choices">
        <div className="settings-accent__swatches">
          {ACCENTS.map(([name, color]) => (
            <button
              key={color}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={color === value}
              onClick={() => choose(color)}
            >
              <span aria-hidden="true" style={{ backgroundColor: color }}>
                {color === value && "✓"}
              </span>
            </button>
          ))}
        </div>
        <div className="settings-accent__custom">
          <label htmlFor="accent-hex">Hex</label>
          <input
            id="accent-hex"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="accent-feedback"
            aria-invalid={showError}
            value={draft}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setDraft(next);
              setShowError(false);
              const color = parseAccent(next);
              if (color && color !== value) onChange(color);
            }}
            onBlur={() => {
              const color = parseAccent(draft);
              if (color) setDraft(color);
              else setShowError(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") choose(value);
            }}
          />
          {(draft !== DEFAULT_ACCENT || value !== DEFAULT_ACCENT) && (
            <button
              type="button"
              className="text-button"
              onClick={() => choose(DEFAULT_ACCENT)}
            >
              Reset
            </button>
          )}
        </div>
        <small id="accent-feedback" role="status">
          {showError
            ? `Enter six hex digits, like #77B9FF. Kept ${value}.`
            : displayed !== value
              ? `Using ${displayed} for readability.`
              : null}
        </small>
      </div>
    </div>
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
        <h2 id="game-preferences-title">Game preferences</h2>
        <p>Changes apply immediately on this device.</p>
      </header>
      <div className="settings-preference-list">
        <AccentPreference
          value={preferences.accentColor}
          onChange={(accentColor) => onChange({ ...preferences, accentColor })}
        />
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
  const [saveFailed, setSaveFailed] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsWorkspaceTab>(() =>
    preferences.rememberSettingsTab ? preferences.lastSettingsTab : "recovery"
  );

  useEffect(() => {
    applyCoachPreferences(preferences);
  }, [preferences]);

  function commitPreferences(next: CoachPreferences): void {
    setPreferences(next);
    setSaveFailed(!saveCoachPreferences(next));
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
        {SETTINGS_TABS.map((tab, index) => (
          <button
            aria-controls={`settings-panel-${tab.id}`}
            aria-selected={activeTab === tab.id}
            id={`settings-tab-${tab.id}`}
            key={tab.id}
            onClick={() => chooseTab(tab.id)}
            onKeyDown={(event) => {
              const count = SETTINGS_TABS.length;
              const target = {
                ArrowLeft: (index + count - 1) % count,
                ArrowRight: (index + 1) % count,
                Home: 0,
                End: count - 1
              }[event.key];
              if (target === undefined) return;
              event.preventDefault();
              const next = SETTINGS_TABS[target]!;
              chooseTab(next.id);
              document.getElementById(`settings-tab-${next.id}`)?.focus();
            }}
            role="tab"
            tabIndex={activeTab === tab.id ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>
      {saveFailed && (
        <p role="alert">
          Couldn’t save preferences on this device. Changes are temporary.
        </p>
      )}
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
