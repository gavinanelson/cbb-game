import { useEffect, useMemo, useRef, useState } from "react";
import type { ProgramView } from "@cbb/contracts";

import { CommandConfirmationDialog, CommandStatus } from "./command-state.js";
import { CoachIdentity } from "./identity-system.js";
import { usePhone } from "./phone-navigation.js";
import { formatPrestigeStars, formatPrestigeSummary } from "./prestige.js";
import {
  ConferenceMark,
  divisionOneSchool,
  ProgramMark
} from "./program-mark.js";

type ProgramPickerKey =
  "ArrowDown" | "ArrowLeft" | "ArrowRight" | "ArrowUp" | "Home" | "End";

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function programPickerNextIndex(
  key: ProgramPickerKey,
  currentIndex: number,
  programCount: number
): number {
  if (programCount <= 1) return 0;
  if (key === "Home") return 0;
  if (key === "End") return programCount - 1;
  const delta = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  return (currentIndex + delta + programCount) % programCount;
}

export function DynastyProgramPicker({
  message,
  mode,
  onConfirm,
  programs
}: {
  message?: string | undefined;
  mode: "program" | "coach";
  onConfirm: (programId: string) => Promise<void>;
  programs: ProgramView[];
}): React.JSX.Element {
  const phone = usePhone();
  const [query, setQuery] = useState("");
  const [selectedProgramId, setSelectedProgramId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const submissionInFlight = useRef(false);
  const confirmationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pendingKeyboardFocusIndex = useRef<number | undefined>(undefined);
  const programButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const schools = useMemo(
    () =>
      programs.toSorted((a, b) =>
        a.displayName.localeCompare(b.displayName, "en-US")
      ),
    [programs]
  );
  const visiblePrograms = useMemo(() => {
    const needle = normalized(query);
    if (needle.length === 0) {
      return schools;
    }
    const league = schools.filter(
      (program) => normalized(program.conferenceName) === needle
    );
    if (league.length) return league;
    return schools.filter((program) =>
      [
        program.displayName,
        program.shortName,
        program.locationName,
        program.conferenceName,
        program.arenaName,
        program.arenaLocation,
        divisionOneSchool(program.id, program.displayName)?.coach ?? ""
      ].some((value) => normalized(value).includes(needle))
    );
  }, [schools, query]);
  useEffect(() => {
    const index = pendingKeyboardFocusIndex.current;
    if (index === undefined) return;
    pendingKeyboardFocusIndex.current = undefined;
    programButtonRefs.current[index]?.focus();
  }, [selectedProgramId]);
  const selectedProgram = programs.find(
    (program) => program.id === selectedProgramId
  );
  const roleLabel = mode === "coach" ? "Head coach" : "Program director";
  const roleBadge = mode === "coach" ? "HC" : "AD";
  const roleDetail =
    mode === "coach" ? "Career follows the coach" : "Stay with this program";
  const roleOrigin =
    mode === "coach"
      ? "Start your career as the selected program’s head coach."
      : "Staff may change; you continue managing the selected program.";

  async function confirm(): Promise<void> {
    if (selectedProgramId === undefined || submissionInFlight.current) {
      return;
    }
    submissionInFlight.current = true;
    setSubmitting(true);
    try {
      await onConfirm(selectedProgramId);
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <section
        aria-busy={submitting}
        aria-hidden={confirmationOpen ? true : undefined}
        aria-labelledby="dynasty-program-picker-title"
        className="dynasty-program-picker"
        inert={confirmationOpen ? true : undefined}
      >
        <ol aria-label="Dynasty setup progress" className="first-run-progress">
          <li className="is-complete">
            <span>01</span>
            <strong>League saved</strong>
          </li>
          <li aria-current="step" className="is-current">
            <span>02</span>
            <strong>Sign appointment</strong>
          </li>
          <li>
            <span>03</span>
            <strong>Open program dashboard</strong>
          </li>
        </ol>
        <header className="dynasty-program-picker__hero">
          <div>
            <span className="section-kicker">Program selection</span>
            <h2 id="dynasty-program-picker-title">
              {mode === "coach"
                ? "Choose your first program."
                : "Choose the institution you’ll run."}
            </h2>
            <p>
              Select one of {programs.length} programs for your{" "}
              {mode === "coach" ? "coaching career" : "dynasty"}. You will
              review the choice once before week one opens.
            </p>
          </div>
          <div className="dynasty-program-picker__hero-context">
            <div className="dynasty-program-picker__role-dossier">
              <div className="dynasty-program-picker__role-credential">
                <span
                  aria-hidden="true"
                  className="dynasty-program-picker__role-badge"
                >
                  {roleBadge}
                </span>
                <CoachIdentity
                  badge={roleBadge}
                  detail={roleDetail}
                  identityKey={`first-appointment:${mode}`}
                  roleLabel={roleLabel}
                  variant="credential"
                />
              </div>
              <small>{roleOrigin}</small>
            </div>
            <div
              className="dynasty-program-picker__count"
              aria-label="Program count"
            >
              <strong>{programs.length}</strong>
              <span>programs ready</span>
            </div>
          </div>
        </header>

        <div className="dynasty-program-picker__controls">
          <label htmlFor="dynasty-program-search">
            Search all {programs.length} programs
          </label>
          <input
            autoFocus={!phone}
            id="dynasty-program-search"
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setSelectedProgramId(undefined);
            }}
            placeholder="School, conference, coach, or arena"
            type="search"
            value={query}
          />
          <div className="dynasty-program-picker__search-meta">
            <span aria-live="polite">
              {visiblePrograms.length} match
              {visiblePrograms.length === 1 ? "" : "es"}
            </span>
            <small id="dynasty-program-picker-help">
              <kbd>↑</kbd>
              <kbd>↓</kbd> move · <kbd>Enter</kbd> select
            </small>
          </div>
        </div>

        {visiblePrograms.length === 0 ? (
          <div className="empty-state" role="status">
            <strong>No programs match that search.</strong>
            <span>Try a location, conference, arena, or shorter name.</span>
          </div>
        ) : (
          <div
            aria-describedby="dynasty-program-picker-help"
            aria-label="Programs"
            className="dynasty-program-picker__grid"
          >
            {visiblePrograms.map((program, index) => {
              const selected = selectedProgramId === program.id;
              const school = divisionOneSchool(program.id, program.displayName);
              return (
                <button
                  aria-pressed={selected}
                  className={`dynasty-program-card${
                    selected ? " dynasty-program-card--selected" : ""
                  }`}
                  data-program-id={program.id}
                  key={program.id}
                  onClick={(event) => {
                    setSelectedProgramId(program.id);
                    if (phone) {
                      confirmationTriggerRef.current = event.currentTarget;
                      setConfirmationOpen(true);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key !== "ArrowDown" &&
                      event.key !== "ArrowLeft" &&
                      event.key !== "ArrowRight" &&
                      event.key !== "ArrowUp" &&
                      event.key !== "Home" &&
                      event.key !== "End"
                    ) {
                      return;
                    }
                    event.preventDefault();
                    const nextIndex = programPickerNextIndex(
                      event.key,
                      index,
                      visiblePrograms.length
                    );
                    const nextProgram = visiblePrograms[nextIndex];
                    if (nextProgram !== undefined) {
                      pendingKeyboardFocusIndex.current = nextIndex;
                      setSelectedProgramId(nextProgram.id);
                      programButtonRefs.current[nextIndex]?.focus();
                    }
                  }}
                  ref={(element) => {
                    programButtonRefs.current[index] = element;
                  }}
                  tabIndex={
                    selected || (selectedProgramId === undefined && index === 0)
                      ? 0
                      : -1
                  }
                  type="button"
                >
                  <ProgramMark
                    className="dynasty-program-card__mark"
                    displayName={program.displayName}
                    programId={program.id}
                  />
                  <span className="dynasty-program-card__identity">
                    <strong>{program.displayName}</strong>
                    <small>
                      <ConferenceMark
                        conferenceId={program.conferenceId}
                        name={program.conferenceName}
                      />
                      {program.conferenceName} ·{" "}
                      {school?.coach ?? program.locationName}
                      {program.prestige !== undefined && (
                        <>
                          {" "}
                          ·{" "}
                          <span title={formatPrestigeSummary(program.prestige)}>
                            {formatPrestigeStars(program.prestige)}
                          </span>
                        </>
                      )}
                    </small>
                  </span>
                  <span
                    aria-hidden="true"
                    className="dynasty-program-card__selection"
                  >
                    {selected ? "✓ Selected" : ""}
                  </span>
                  <span className="dynasty-program-card__arena">
                    {program.arenaName}
                    <small>
                      {program.arenaCapacity.toLocaleString()} seats ·{" "}
                      {program.rosterCount} players
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!phone && (
          <footer className="dynasty-program-picker__commit">
            <div className="dynasty-program-picker__appointment">
              <div className="dynasty-program-picker__appointment-link">
                {selectedProgram === undefined ? (
                  <span className="dynasty-program-picker__program-credential is-empty">
                    <span className="dynasty-program-picker__program-placeholder">
                      ?
                    </span>
                    <span>
                      <strong>No program selected</strong>
                      <small>Choose a card to complete the appointment</small>
                    </span>
                  </span>
                ) : (
                  <span className="dynasty-program-picker__program-credential">
                    <ProgramMark
                      className="dynasty-program-picker__selected-mark"
                      displayName={selectedProgram.displayName}
                      programId={selectedProgram.id}
                    />
                    <span>
                      <strong>{selectedProgram.displayName}</strong>
                      <small>
                        {selectedProgram.locationName} ·{" "}
                        {selectedProgram.conferenceName}
                      </small>
                    </span>
                  </span>
                )}
              </div>
              <CommandStatus
                label={submitting ? "Signing appointment" : "League saved"}
                message={
                  submitting
                    ? "Opening your program’s first week."
                    : (message ?? "The league is saved.")
                }
                state={submitting ? "pending" : "saved"}
              />
              <p className="dynasty-program-picker__handoff">
                <span>Next</span>
                <strong>Week Dashboard</strong>
                <small>
                  {selectedProgram === undefined
                    ? "Select a program to continue."
                    : `${selectedProgram.shortName} opens with the current schedule, roster, and program state.`}
                </small>
              </p>
            </div>
            <button
              className="button button--primary"
              disabled={selectedProgram === undefined || submitting}
              onClick={(event) => {
                confirmationTriggerRef.current = event.currentTarget;
                setConfirmationOpen(true);
              }}
              ref={confirmationTriggerRef}
              type="button"
            >
              {submitting
                ? "Signing appointment…"
                : selectedProgram === undefined
                  ? "Select a program"
                  : mode === "coach"
                    ? `Sign with ${selectedProgram.shortName}`
                    : `Accept ${selectedProgram.shortName} control`}
            </button>
          </footer>
        )}
      </section>
      {confirmationOpen && selectedProgram !== undefined && (
        <CommandConfirmationDialog
          busy={submitting}
          cancelLabel="Keep choosing"
          kicker="Your appointment"
          confirmLabel="Confirm appointment"
          description={`You’ll join ${selectedProgram.displayName} as ${roleLabel.toLowerCase()}. ${
            mode === "coach"
              ? "Your career follows the head coach through future job changes."
              : "You’ll stay at this program even if the head coach leaves."
          } Your schedule and roster will be ready on the Week Dashboard.`}
          onCancel={() => setConfirmationOpen(false)}
          onConfirm={() => {
            void confirm().finally(() => setConfirmationOpen(false));
          }}
          returnFocusRef={confirmationTriggerRef}
          subject={`${roleLabel} → ${selectedProgram.displayName}`}
          title={`Accept the ${selectedProgram.shortName} appointment?`}
        />
      )}
    </>
  );
}
