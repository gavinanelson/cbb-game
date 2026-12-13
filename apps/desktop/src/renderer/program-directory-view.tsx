import { useId, useMemo, useState } from "react";
import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";

import { ConferenceMark, ProgramMark } from "./program-mark.js";
import "./program-directory-view.css";

export interface ProgramDirectoryViewProps {
  league?: LeagueSnapshotView | undefined;
  onRoster?: ((programId: string) => void) | undefined;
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

function ProgramDirectoryCard({
  controlled,
  record,
  onRoster,
  onSelectProgram,
  program
}: {
  controlled: boolean;
  record?: string | undefined;
  onRoster?: ProgramDirectoryViewProps["onRoster"];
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
          {record ?? program.locationName} · {program.conferenceName}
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
        {onRoster && (
          <button
            type="button"
            className="program-directory-card__action"
            aria-label={"Open " + program.displayName + " roster"}
            onClick={() => onRoster(program.id)}
          >
            Roster →
          </button>
        )}
      </article>
    </li>
  );
}

export function ProgramDirectoryView({
  activeProgramId,
  league,
  onRoster,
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
  const [sort, setSort] = useState("name");
  const records = useMemo(() => {
    const ranks = new Map(
      league?.polls.media.map((row) => [row.programId, row.rank])
    );
    return new Map(
      league?.conferences.flatMap((conf) =>
        conf.entries.map((row) => {
          const rank = ranks.get(row.programId);
          return [
            row.programId,
            {
              rank: rank ?? Infinity,
              wins: row.wins,
              label:
                (rank ? "#" + rank + " · " : "") + row.wins + "–" + row.losses
            }
          ] as const;
        })
      )
    );
  }, [league]);
  const visiblePrograms = useMemo(
    () =>
      filterProgramDirectory(programs, {
        conferenceId: selectedConferenceId,
        query
      }).sort((a, b) => {
        const left = records.get(a.id),
          right = records.get(b.id);
        const diff =
          sort === "wins"
            ? (right?.wins ?? 0) - (left?.wins ?? 0)
            : sort === "rank"
              ? (left?.rank ?? Infinity) - (right?.rank ?? Infinity)
              : 0;
        return diff || a.displayName.localeCompare(b.displayName, "en-US");
      }),
    [programs, query, selectedConferenceId, sort, records]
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
          <h2 id="program-directory-title">National program directory</h2>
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
        {league && (
          <label className="program-directory__field">
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="name">School</option>
              <option value="rank">Media rank</option>
              <option value="wins">Wins</option>
            </select>
          </label>
        )}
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
                record={records.get(program.id)?.label}
                onRoster={onRoster}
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
