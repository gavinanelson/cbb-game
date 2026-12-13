import type { CSSProperties } from "react";
import { useId, useMemo, useState } from "react";
import type { ProgramView } from "@cbb/contracts";

import { ConferenceMark, ProgramMark } from "./program-mark.js";
import "./program-directory-view.css";

export interface ProgramDirectoryViewProps {
  activeProgramId?: string | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  programs: readonly ProgramView[];
}

export interface ProgramDirectoryFilters {
  conferenceId: string;
  query: string;
}

export interface ProgramDirectoryConference {
  id: string;
  name: string;
  programCount: number;
}

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase("en-US");
}

export function filterProgramDirectory(
  programs: readonly ProgramView[],
  filters: ProgramDirectoryFilters
): ProgramView[] {
  const query = normalized(filters.query);
  return programs.filter((program) => {
    if (
      filters.conferenceId.length > 0 &&
      program.conferenceId !== filters.conferenceId
    ) {
      return false;
    }
    if (query.length === 0) {
      return true;
    }
    return [
      program.displayName,
      program.shortName,
      program.locationName,
      program.conferenceName,
      program.arenaName,
      program.arenaLocation
    ].some((value) => normalized(value).includes(query));
  });
}

export function programDirectoryConferences(
  programs: readonly ProgramView[]
): ProgramDirectoryConference[] {
  const conferences = new Map<string, ProgramDirectoryConference>();
  for (const program of programs) {
    const existing = conferences.get(program.conferenceId);
    if (existing === undefined) {
      conferences.set(program.conferenceId, {
        id: program.conferenceId,
        name: program.conferenceName,
        programCount: 1
      });
    } else {
      existing.programCount += 1;
    }
  }
  return [...conferences.values()].sort(
    (left, right) =>
      left.name.localeCompare(right.name, "en-US") ||
      left.id.localeCompare(right.id, "en-US")
  );
}

function colorStyle(program: ProgramView): CSSProperties {
  return {
    "--program-directory-primary": program.primaryColor,
    "--program-directory-secondary": program.secondaryColor
  } as CSSProperties;
}

function ProgramDirectoryCard({
  controlled,
  onSelectProgram,
  program
}: {
  controlled: boolean;
  onSelectProgram?: ((programId: string) => void) | undefined;
  program: ProgramView;
}): React.JSX.Element {
  const identity = (
    <>
      <ProgramMark
        className="program-directory-card__mark"
        decorative
        displayName={program.displayName}
        programId={program.id}
      />
      <span className="program-directory-card__identity-copy">
        <strong>{program.displayName}</strong>
        <small>
          {program.locationName} · {program.shortName}
        </small>
      </span>
      {controlled && (
        <span
          aria-label={`${program.displayName} is your team`}
          className="program-directory-card__controlled"
        >
          Your team
        </span>
      )}
    </>
  );

  return (
    <li
      className={`program-directory-card${
        controlled
          ? " program-directory-card--controlled is-user-affiliated"
          : ""
      }`}
      data-controlled-program={controlled ? "true" : undefined}
      data-program-id={program.id}
      style={colorStyle(program)}
    >
      <article>
        {onSelectProgram === undefined ? (
          <div className="program-directory-card__identity">{identity}</div>
        ) : (
          <button
            aria-label={`Open ${program.displayName} program`}
            className="program-directory-card__identity program-directory-card__identity--link"
            onClick={() => onSelectProgram(program.id)}
            type="button"
          >
            {identity}
          </button>
        )}
        <span className="program-directory-card__conference">
          <ConferenceMark
            conferenceId={program.conferenceId}
            name={program.conferenceName}
          />
          {program.conferenceName}
        </span>
        <span className="program-directory-card__arena">
          <strong>{program.arenaName}</strong>
          <small>{program.arenaLocation}</small>
        </span>
        <span className="program-directory-card__number">
          {program.arenaCapacity.toLocaleString("en-US")}
        </span>
        <span className="program-directory-card__number">
          {program.rosterCount} players
        </span>
        <span aria-hidden="true" className="program-directory-card__action">
          View →
        </span>
      </article>
    </li>
  );
}

export function ProgramDirectoryView({
  activeProgramId,
  onSelectProgram,
  programs
}: ProgramDirectoryViewProps): React.JSX.Element {
  const searchId = useId();
  const conferenceId = useId();
  const resultStatusId = useId();
  const [query, setQuery] = useState("");
  const [selectedConferenceId, setSelectedConferenceId] = useState("");
  const conferences = useMemo(
    () => programDirectoryConferences(programs),
    [programs]
  );
  const visiblePrograms = useMemo(
    () =>
      filterProgramDirectory(programs, {
        conferenceId: selectedConferenceId,
        query
      }),
    [programs, query, selectedConferenceId]
  );
  const activeProgram = programs.find(
    (program) => program.id === activeProgramId
  );
  const filtersActive =
    query.trim().length > 0 || selectedConferenceId.length > 0;

  return (
    <section
      aria-labelledby="program-directory-title"
      className="program-directory"
    >
      <header className="program-directory__header">
        <div>
          <span className="program-directory__kicker">League programs</span>
          <h2 id="program-directory-title">National program directory</h2>
          <p>
            Search the complete saved universe by program, location, conference,
            or arena.
          </p>
        </div>
        <div className="program-directory__summary">
          <strong>{programs.length.toLocaleString("en-US")}</strong>
          <span>programs</span>
          <small>
            {activeProgram === undefined
              ? "No controlled program in this directory"
              : `${activeProgram.displayName} controlled`}
          </small>
        </div>
      </header>

      <div
        aria-label="Program directory filters"
        className="program-directory__filters"
        role="search"
      >
        <div className="program-directory__field">
          <label htmlFor={searchId}>Search programs</label>
          <input
            aria-describedby={resultStatusId}
            id={searchId}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Program, city, arena, or conference"
            type="search"
            value={query}
          />
        </div>
        <div className="program-directory__field">
          <label htmlFor={conferenceId}>Conference</label>
          <select
            aria-describedby={resultStatusId}
            id={conferenceId}
            onChange={(event) =>
              setSelectedConferenceId(event.currentTarget.value)
            }
            value={selectedConferenceId}
          >
            <option value="">All conferences ({programs.length})</option>
            {conferences.map((conference) => (
              <option key={conference.id} value={conference.id}>
                {conference.name} ({conference.programCount})
              </option>
            ))}
          </select>
        </div>
        {filtersActive && (
          <button
            className="program-directory__clear"
            onClick={() => {
              setQuery("");
              setSelectedConferenceId("");
            }}
            type="button"
          >
            Clear filters
          </button>
        )}
      </div>

      <p
        aria-live="polite"
        className="program-directory__result-status"
        id={resultStatusId}
        role="status"
      >
        Showing {visiblePrograms.length.toLocaleString("en-US")} of{" "}
        {programs.length.toLocaleString("en-US")} programs
      </p>

      {visiblePrograms.length === 0 ? (
        <div className="program-directory__empty" role="status">
          <strong>
            {programs.length === 0
              ? "No programs are available."
              : "No programs match these filters."}
          </strong>
          <span>
            {programs.length === 0
              ? "Start or load a dynasty to populate the directory."
              : "Try a shorter search or select another conference."}
          </span>
          {filtersActive && (
            <button
              onClick={() => {
                setQuery("");
                setSelectedConferenceId("");
              }}
              type="button"
            >
              Show all programs
            </button>
          )}
        </div>
      ) : (
        <div className="program-directory__ledger">
          <div className="program-directory__columns" aria-hidden="true">
            <span>Program</span>
            <span>Conference</span>
            <span>Arena</span>
            <span>Capacity</span>
            <span>Roster</span>
            <span>Detail</span>
          </div>
          <ul aria-label="Programs" className="program-directory__grid">
            {visiblePrograms.map((program) => (
              <ProgramDirectoryCard
                controlled={program.id === activeProgramId}
                key={program.id}
                onSelectProgram={onSelectProgram}
                program={program}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
