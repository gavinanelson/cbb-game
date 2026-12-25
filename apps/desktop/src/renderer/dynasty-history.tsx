import type {
  HistoryIndexView,
  HistorySeasonDetail,
  LeagueMemoryPage,
  ProgramView,
  TournamentHistoryView,
  WeekDashboard
} from "@cbb/contracts";
import { useEffect, useRef, useState } from "react";
import type { LeagueMemoryPageInput } from "./league-memory-view.js";
import { ProgramMark } from "./program-mark.js";
import "./dynasty-history.css";

type Season = HistoryIndexView["seasons"][number];
type Scope = "program" | "national";
type OpenGame = ((gameId: string, seasonId: string) => void) | undefined;
type SelectProgram = ((id: string) => void) | undefined;
export type LoadFinals = (
  input: LeagueMemoryPageInput
) => Promise<LeagueMemoryPage>;

function TrophyGlyph(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className="trophy-banner__icon"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
    >
      <path d="M8 21h8" />
      <path d="M12 17v4" />
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3" />
      <path d="M17 6h3v2a3 3 0 0 1-3 3" />
    </svg>
  );
}

function SchoolLabel({
  isUser = false,
  onSelectProgram,
  program,
  useShortName = false
}: {
  isUser?: boolean | undefined;
  onSelectProgram?: SelectProgram;
  program: ProgramView | undefined;
  useShortName?: boolean | undefined;
}): React.JSX.Element {
  const text = program
    ? useShortName
      ? program.shortName
      : program.displayName
    : "Unknown program";

  if (onSelectProgram !== undefined && program !== undefined) {
    return (
      <button
        aria-label={`Open ${program.displayName} program`}
        className="history-school-link"
        onClick={() => onSelectProgram(program.id)}
        type="button"
      >
        <span>{text}</span>
        {isUser && <small className="history-you-tag">You</small>}
      </button>
    );
  }

  return (
    <span className="history-school-text">
      <strong>
        {text}
        {isUser && " · You"}
      </strong>
    </span>
  );
}

export function SelectionResult({
  tournament,
  program,
  programs,
  open,
  bracket
}: {
  tournament: TournamentHistoryView;
  program: ProgramView;
  programs: ProgramView[];
  open: ((id: string) => void) | undefined;
  bracket: () => void;
}) {
  const { selectionSnapshot, bracket: field } = tournament;
  if (
    !selectionSnapshot ||
    tournament.controlledProgramId !== program.id ||
    !field
  )
    return null;
  const entry = selectionSnapshot.entries.find(
    (e) => e.programId === program.id
  );
  const region = field.regions.find((r) =>
    r.slots.some((s) => s.programId === program.id)
  );
  const slot = region?.slots.find((s) => s.programId === program.id);
  // A team's opening game may be a play-in, and may have no opponent yet.
  const order = new Map(field.rounds.map((round) => [round.id, round.order]));
  const first = field.games
    .filter(
      (g) => g.homeProgramId === program.id || g.awayProgramId === program.id
    )
    .toSorted(
      (a, b) =>
        (order.get(a.roundId) ?? Infinity) - (order.get(b.roundId) ?? Infinity)
    )[0];
  const rivalId =
    first?.homeProgramId === program.id
      ? first.awayProgramId
      : first?.homeProgramId;
  const rival = programs.find((p) => p.id === rivalId);
  const round = field.rounds.find((r) => r.id === first?.roundId);
  const selected = !!(entry || slot || first);
  return (
    <section
      className="dynasty-book dynasty-selection"
      aria-label="Selection Sunday"
    >
      <small>Selection Sunday · {selectionSnapshot.label}</small>
      <h3>
        {program.shortName}{" "}
        {selected
          ? slot
            ? "· No. " + slot.seed + " seed · " + region?.name
            : "made the field"
          : "missed the national field"}
      </h3>
      {entry && (
        <p>
          {entry.wins}–{entry.losses} at selection · Committee rank #
          {entry.rank}
        </p>
      )}
      {selected && (
        <p>
          {round?.label ?? "Opening game"} ·{" "}
          {rival ? (
            open ? (
              <button type="button" onClick={() => open(rival.id)}>
                {rival.displayName}
              </button>
            ) : (
              rival.displayName
            )
          ) : (
            "Opponent pending"
          )}
        </p>
      )}
      <button type="button" onClick={bracket}>
        View bracket →
      </button>
    </section>
  );
}

export function titleLeaders(archives: Season[]) {
  const titles = new Map<string, number[]>();
  for (const year of archives) {
    const id = year.championProgramId;
    if (id && year.status === "archived")
      titles.set(id, [...(titles.get(id) ?? []), year.seasonYear]);
  }
  return [...titles.entries()].sort((a, b) => b[1].length - a[1].length);
}

export function programHistory(archives: Season[], id: string) {
  const rows = archives.filter(
    (s) => s.status === "archived" && s.controlledProgram?.programId === id
  );
  const wins = rows.reduce((n, s) => n + s.controlledProgram!.wins, 0);
  const losses = rows.reduce((n, s) => n + s.controlledProgram!.losses, 0);
  const best = rows.toSorted(
    (a, b) =>
      b.controlledProgram!.wins - a.controlledProgram!.wins ||
      a.controlledProgram!.losses - b.controlledProgram!.losses
  )[0];
  return {
    wins,
    losses,
    best,
    seasons: rows.length,
    titles: archives.filter(
      (s) => s.status === "archived" && s.championProgramId === id
    ).length,
    secondaryTitles: archives.filter(
      (s) => s.status === "archived" && s.secondaryChampionProgramId === id
    ).length
  };
}

export function ProgramCareerHeader({
  archives,
  program,
  choose
}: {
  archives: Season[];
  program: ProgramView;
  choose: (season: Season) => void;
}) {
  const summary = programHistory(archives, program.id);
  if (summary.seasons === 0) return null;
  const winPct =
    summary.wins + summary.losses > 0
      ? ((100 * summary.wins) / (summary.wins + summary.losses)).toFixed(1)
      : "—";

  return (
    <section
      className="dynasty-book dynasty-career-header"
      aria-label="Dynasty career ledger"
    >
      <header className="dynasty-career-header__top">
        <div>
          <small>Dynasty career</small>
          <h3>{program.shortName} · All-time ledger</h3>
        </div>
        {summary.best && (
          <button
            className="career-best-btn"
            type="button"
            onClick={() => choose(summary.best!)}
          >
            Best · {summary.best.seasonYear} (
            {summary.best.controlledProgram!.wins}–
            {summary.best.controlledProgram!.losses}) →
          </button>
        )}
      </header>
      <dl className="career-ledger">
        <div>
          <dt>All-Time W–L</dt>
          <dd>
            {summary.wins}–{summary.losses}
          </dd>
        </div>
        <div>
          <dt>Win %</dt>
          <dd>{winPct}%</dd>
        </div>
        <div>
          <dt>National Titles</dt>
          <dd>{summary.titles}</dd>
        </div>
        <div>
          <dt>Secondary Titles</dt>
          <dd>{summary.secondaryTitles}</dd>
        </div>
        <div>
          <dt>Seasons Coached</dt>
          <dd>{summary.seasons}</dd>
        </div>
        <div>
          <dt>Best Record</dt>
          <dd>
            {summary.best
              ? `${summary.best.controlledProgram!.wins}–${summary.best.controlledProgram!.losses}`
              : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function ProgramSeasonTimeline({
  activeSeasonKey,
  archives,
  choose,
  currentPhaseLabel,
  dashboard,
  onSelectCurrent,
  onSelectProgram,
  program,
  programs
}: {
  activeSeasonKey: string;
  archives: Season[];
  choose: (season: Season) => void;
  currentPhaseLabel: string;
  dashboard: WeekDashboard;
  onSelectCurrent: () => void;
  onSelectProgram?: SelectProgram;
  program: ProgramView;
  programs: ProgramView[];
}) {
  if (archives.length === 0) return null;
  const schools = new Map(programs.map((p) => [p.id, p]));
  const currentSelected = activeSeasonKey === "current";

  return (
    <section
      className="dynasty-book dynasty-timeline"
      aria-label="Season-by-season timeline"
    >
      <header className="dynasty-section-head">
        <div>
          <small>Program archive</small>
          <h3>Season-by-season history</h3>
        </div>
        <span className="dynasty-section-count">
          {archives.length + 1} seasons
        </span>
      </header>
      <div className="history-table-scroll">
        <table className="history-timeline-table">
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col">Record</th>
              <th scope="col">Conf</th>
              <th scope="col">Postseason / Champion</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr
              className={
                currentSelected
                  ? "is-selected is-current-season"
                  : "is-current-season"
              }
            >
              <td className="timeline-year">
                <strong>{dashboard.summary.seasonYear}</strong>
                <small>Current</small>
              </td>
              <td className="timeline-record">
                {dashboard.wins}–{dashboard.losses}
              </td>
              <td className="timeline-conf">
                {dashboard.conferenceWins}–{dashboard.conferenceLosses}
              </td>
              <td className="timeline-postseason">{currentPhaseLabel}</td>
              <td className="timeline-action">
                <button
                  aria-current={currentSelected ? "true" : undefined}
                  className="timeline-open-btn"
                  onClick={onSelectCurrent}
                  type="button"
                >
                  {currentSelected ? "Viewing" : "Open →"}
                </button>
              </td>
            </tr>
            {archives.map((season) => {
              const rowKey = `archive:${season.seasonId}`;
              const isSelected = activeSeasonKey === rowKey;
              const isNatChamp = season.championProgramId === program.id;
              const isSecChamp =
                season.secondaryChampionProgramId === program.id;
              const champion = season.championProgramId
                ? schools.get(season.championProgramId)
                : undefined;
              const rec = season.controlledProgram;
              const rowClasses = [
                isSelected ? "is-selected" : "",
                isNatChamp || isSecChamp ? "is-user-affiliated is-champion" : ""
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <tr className={rowClasses || undefined} key={season.seasonId}>
                  <td className="timeline-year">
                    <strong>{season.seasonYear}</strong>
                  </td>
                  <td className="timeline-record">
                    {rec ? `${rec.wins}–${rec.losses}` : "—"}
                  </td>
                  <td className="timeline-conf">
                    {rec?.conferenceWins !== undefined &&
                    rec?.conferenceLosses !== undefined
                      ? `${rec.conferenceWins}–${rec.conferenceLosses}`
                      : "—"}
                  </td>
                  <td className="timeline-postseason">
                    {isNatChamp ? (
                      <span className="timeline-title-label">
                        National champion
                      </span>
                    ) : isSecChamp ? (
                      <span className="timeline-title-label">
                        Secondary champion
                      </span>
                    ) : champion ? (
                      <span className="timeline-champ-cell">
                        <small>Champ:</small>
                        <SchoolLabel
                          onSelectProgram={onSelectProgram}
                          program={champion}
                          useShortName
                        />
                      </span>
                    ) : (
                      "Archived"
                    )}
                  </td>
                  <td className="timeline-action">
                    <button
                      aria-current={isSelected ? "true" : undefined}
                      aria-label={`Open ${season.seasonYear} season archive`}
                      className="timeline-open-btn"
                      onClick={() => choose(season)}
                      type="button"
                    >
                      {isSelected ? "Viewing" : "Recap →"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ChampionsTimeline({
  activeSeasonKey,
  archives,
  choose,
  onSelectProgram,
  program,
  programs
}: {
  activeSeasonKey: string;
  archives: Season[];
  choose: (season: Season) => void;
  onSelectProgram?: SelectProgram;
  program: ProgramView;
  programs: ProgramView[];
}) {
  if (archives.length === 0) return null;
  const schools = new Map(programs.map((p) => [p.id, p]));

  return (
    <section
      className="dynasty-book dynasty-timeline"
      aria-label="Champions timeline"
    >
      <header className="dynasty-section-head">
        <div>
          <small>National archive</small>
          <h3>Champions timeline</h3>
        </div>
        <span className="dynasty-section-count">
          {archives.length} {archives.length === 1 ? "season" : "seasons"}
        </span>
      </header>
      <div className="history-table-scroll">
        <table className="history-timeline-table history-timeline-table--champions">
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col">National Champion</th>
              <th scope="col">Secondary Champion</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {archives.map((season) => {
              const rowKey = `archive:${season.seasonId}`;
              const isSelected = activeSeasonKey === rowKey;
              const natChamp = season.championProgramId
                ? schools.get(season.championProgramId)
                : undefined;
              const secChamp = season.secondaryChampionProgramId
                ? schools.get(season.secondaryChampionProgramId)
                : undefined;
              const userWon =
                season.championProgramId === program.id ||
                season.secondaryChampionProgramId === program.id;

              return (
                <tr
                  className={
                    [
                      isSelected ? "is-selected" : "",
                      userWon ? "is-user-affiliated" : ""
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  key={season.seasonId}
                >
                  <td className="timeline-year">
                    <strong>{season.seasonYear}</strong>
                  </td>
                  <td className="timeline-school-cell">
                    {season.championProgramId ? (
                      <div className="timeline-school">
                        <ProgramMark
                          className="timeline-school__mark"
                          decorative
                          displayName={
                            natChamp?.displayName ?? "Unknown program"
                          }
                          programId={season.championProgramId}
                        />
                        <SchoolLabel
                          isUser={season.championProgramId === program.id}
                          onSelectProgram={onSelectProgram}
                          program={natChamp}
                        />
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="timeline-school-cell">
                    {season.secondaryChampionProgramId ? (
                      <div className="timeline-school">
                        <ProgramMark
                          className="timeline-school__mark"
                          decorative
                          displayName={
                            secChamp?.displayName ?? "Unknown program"
                          }
                          programId={season.secondaryChampionProgramId}
                        />
                        <SchoolLabel
                          isUser={
                            season.secondaryChampionProgramId === program.id
                          }
                          onSelectProgram={onSelectProgram}
                          program={secChamp}
                        />
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="timeline-action">
                    <button
                      aria-current={isSelected ? "true" : undefined}
                      aria-label={`Open ${season.seasonYear} national archive`}
                      className="timeline-open-btn"
                      onClick={() => choose(season)}
                      type="button"
                    >
                      {isSelected ? "Viewing" : "Open →"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DynastyRecords({
  archives,
  onSelectProgram,
  program,
  programs,
  scope,
  choose
}: {
  archives: Season[];
  onSelectProgram?: SelectProgram;
  program: ProgramView;
  programs: ProgramView[];
  scope: Scope;
  choose: (season: Season) => void;
}) {
  const summary = programHistory(archives, program.id);
  const champions = titleLeaders(archives);
  const schools = new Map(programs.map((p) => [p.id, p]));
  return (
    <section className="dynasty-book" aria-label="Dynasty records">
      {scope === "program" ? (
        <>
          <h3>{program.shortName} · Completed seasons</h3>
          {summary.seasons ? (
            <>
              <dl className="career-ledger">
                <div>
                  <dt>Record</dt>
                  <dd>
                    {summary.wins}–{summary.losses}
                  </dd>
                </div>
                <div>
                  <dt>Win %</dt>
                  <dd>
                    {summary.wins + summary.losses
                      ? (
                          (100 * summary.wins) /
                          (summary.wins + summary.losses)
                        ).toFixed(1)
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Titles</dt>
                  <dd>{summary.titles}</dd>
                </div>
                <div>
                  <dt>Secondary</dt>
                  <dd>{summary.secondaryTitles}</dd>
                </div>
                <div>
                  <dt>Seasons</dt>
                  <dd>{summary.seasons}</dd>
                </div>
              </dl>
              {summary.best && (
                <button type="button" onClick={() => choose(summary.best!)}>
                  Most wins · {summary.best.seasonYear} ·{" "}
                  {summary.best.controlledProgram!.wins}–
                  {summary.best.controlledProgram!.losses} →
                </button>
              )}
            </>
          ) : (
            <p>Finish your first season to start the program record book.</p>
          )}
        </>
      ) : (
        <>
          <header className="dynasty-section-head">
            <div>
              <small>Title leaders</small>
              <h3>National titles by school</h3>
            </div>
            {champions.length > 0 && (
              <span className="dynasty-section-count">
                {champions.length}{" "}
                {champions.length === 1 ? "program" : "programs"}
              </span>
            )}
          </header>
          {champions.length === 0 && (
            <p>The first national champion will appear after the season.</p>
          )}
          <ol className="title-leaders-list">
            {champions.map(([id, years], index) => {
              const team = schools.get(id);
              const isUser = id === program.id;
              return (
                <li
                  className={isUser ? "is-user-affiliated" : undefined}
                  key={id}
                >
                  <span className="title-leaders__rank">#{index + 1}</span>
                  <ProgramMark
                    displayName={team?.displayName ?? "Unknown program"}
                    programId={id}
                    decorative
                  />
                  <span className="title-leaders__identity">
                    <SchoolLabel
                      isUser={isUser}
                      onSelectProgram={onSelectProgram}
                      program={team}
                    />
                    <small>{years.join(", ")}</small>
                  </span>
                  <b className="title-leaders__count">{years.length}</b>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

export function TrophyCase({
  archives,
  compact = false,
  dashboard,
  program,
  programs,
  scope,
  choose
}: {
  archives: Season[];
  compact?: boolean | undefined;
  dashboard: WeekDashboard;
  program: ProgramView;
  programs: ProgramView[];
  scope: Scope;
  choose: (season: Season) => void;
}) {
  const schools = new Map(programs.map((p) => [p.id, p]));
  const trophies = archives.flatMap((s) =>
    [s.championProgramId, s.secondaryChampionProgramId].flatMap((id, i) =>
      s.status !== "archived" ||
      !id ||
      (scope === "program" && id !== program.id)
        ? []
        : [
            {
              s,
              id,
              isNational: i === 0,
              competition: i === 0 ? "National champion" : "Secondary champion"
            }
          ]
    )
  );
  const past = archives.filter(
    (s) =>
      s.status === "archived" && s.controlledProgram?.programId === program.id
  );

  if (compact && trophies.length === 0) {
    return null;
  }

  return (
    <>
      {scope === "program" && !compact && (
        <section className="dynasty-book" aria-label="Program milestones">
          <h3>{dashboard.summary.seasonYear} · Milestones</h3>
          <ol className="milestone-list">
            {[20, 30].map((target) => {
              const years = past
                .filter((s) => s.controlledProgram!.wins >= target)
                .map((s) => s.seasonYear);
              const left = Math.max(0, target - dashboard.wins);
              const pct = Math.min(
                100,
                Math.round((dashboard.wins / target) * 100)
              );
              return (
                <li className="milestone-row" key={target}>
                  <div className="milestone-row__copy">
                    <strong>{target}-win season</strong>
                    <small>
                      {years.length
                        ? "Previously · " + years.join(", ")
                        : left === 0
                          ? "First in this dynasty"
                          : "No previous seasons at this mark"}
                    </small>
                    <div aria-hidden="true" className="milestone-bar">
                      <span
                        className={left === 0 ? "is-reached" : undefined}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <b className={left === 0 ? "milestone-reached" : undefined}>
                    {left === 0 ? "Reached" : left + " to go"}
                  </b>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <section className="dynasty-book" aria-label="Trophy case">
        <header className="dynasty-section-head">
          <h3>
            {scope === "program" ? program.shortName + " · " : ""}Trophy case
          </h3>
          {trophies.length > 0 && (
            <span className="dynasty-section-count">
              {trophies.length} {trophies.length === 1 ? "banner" : "banners"}
            </span>
          )}
        </header>
        {trophies.length === 0 ? (
          <p>
            {scope === "program"
              ? "Win a national or secondary tournament to put a trophy here."
              : "Champions appear after the first completed season."}
          </p>
        ) : (
          <ol className="trophy-shelf">
            {trophies.map(({ s, id, isNational, competition }) => {
              const winner = schools.get(id);
              const isUser = id === program.id;
              return (
                <li
                  className={`trophy-banner${isUser ? " is-user-affiliated" : ""}${isNational ? " is-national" : ""}`}
                  key={s.seasonId + competition}
                >
                  <button
                    className="trophy-banner__btn"
                    type="button"
                    onClick={() => choose(s)}
                  >
                    <div className="trophy-banner__top">
                      <TrophyGlyph />
                      <b>{s.seasonYear}</b>
                    </div>
                    <div className="trophy-banner__body">
                      <ProgramMark
                        className="trophy-banner__mark"
                        decorative
                        displayName={winner?.displayName ?? "Unknown program"}
                        programId={id}
                      />
                      <span>
                        <strong>
                          {winner?.displayName ?? "Unknown program"}
                          {isUser && " · You"}
                        </strong>
                        <small>{competition}</small>
                      </span>
                    </div>
                    <span className="trophy-banner__cue" aria-hidden="true">
                      Archive →
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </>
  );
}

type Final = {
  id: string;
  season: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  note: string;
};
// Preserve the selected game and filters only while the same saved dashboard
// is mounted. A different save or a calendar advance supplies a new object.
const recapReturn = new WeakMap<
  WeekDashboard,
  {
    seasonId: string;
    scope: Scope;
    query: string;
    close: boolean;
    gameId: string;
    list?: { games: Final[]; page: LeagueMemoryPage } | undefined;
  }
>();
export function Results({
  dashboard,
  scope,
  page,
  games,
  programs,
  programId,
  onOpenGame,
  onSelectProgram
}: {
  dashboard: WeekDashboard;
  scope: Scope;
  page?: LeagueMemoryPage;
  games: Final[];
  programs: ProgramView[];
  programId: string;
  onOpenGame: OpenGame;
  onSelectProgram?: SelectProgram;
}) {
  const back = recapReturn.get(dashboard);
  const saved =
    back?.scope === scope && back.seasonId === games[0]?.season
      ? back
      : undefined;
  const [query, setQuery] = useState(saved?.query ?? "");
  const [close, setClose] = useState(saved?.close ?? false);
  const restore = useRef<HTMLButtonElement | null>(null);
  // Restore the selected final after the shell resets scroll during layout.
  useEffect(() => {
    recapReturn.delete(dashboard);
    restore.current?.focus({ preventScroll: true });
    restore.current?.scrollIntoView({ block: "center" });
  }, [dashboard]);
  const schools = new Map(programs.map((p) => [p.id, p]));
  const name = (id: string) => schools.get(id)?.shortName ?? "Unknown program";
  const search = query.trim().toLowerCase();
  const visible = games.filter(
    (g) =>
      (!close || Math.abs(g.homeScore - g.awayScore) <= 5) &&
      [g.home, g.away].some((id) =>
        [name(id), schools.get(id)?.displayName].some((label) =>
          label?.toLowerCase().includes(search)
        )
      )
  );
  if (!games.length)
    return <p>No finals yet. Complete a game to add its box score.</p>;
  return (
    <>
      <div className="book-filter">
        <input
          type="search"
          aria-label="Find a team in loaded finals"
          placeholder="Find team"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          aria-pressed={close}
          onClick={() => setClose(!close)}
        >
          Within 5
        </button>
      </div>
      {visible.length === 0 && (
        <p>
          No matching finals.{" "}
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setClose(false);
            }}
          >
            Clear filters
          </button>
        </p>
      )}
      <ol>
        {visible.map((g) => {
          const ours = programId === g.home || programId === g.away;
          const openBox = () => {
            if (!onOpenGame) return;
            recapReturn.set(dashboard, {
              seasonId: g.season,
              scope,
              query,
              close,
              gameId: g.id,
              list: page ? { games, page } : undefined
            });
            onOpenGame(g.id, g.season);
          };

          if (onSelectProgram !== undefined) {
            const renderTeamLine = (
              id: string,
              score: number,
              won: boolean
            ) => {
              const team = schools.get(id);
              return (
                <div className={`book-final-team${won ? " is-winner" : ""}`}>
                  <ProgramMark
                    className="book-final-team__mark"
                    decorative
                    displayName={team?.displayName ?? "Unknown program"}
                    programId={id}
                  />
                  <SchoolLabel
                    isUser={id === programId}
                    onSelectProgram={onSelectProgram}
                    program={team}
                    useShortName
                  />
                  <b>{score}</b>
                </div>
              );
            };
            return (
              <li
                key={g.id}
                className={ours ? "is-user-affiliated" : undefined}
              >
                <div className="book-final-split">
                  <div className="book-final-split__lines">
                    {renderTeamLine(
                      g.away,
                      g.awayScore,
                      g.awayScore > g.homeScore
                    )}
                    {renderTeamLine(
                      g.home,
                      g.homeScore,
                      g.homeScore > g.awayScore
                    )}
                    <small>{g.note}</small>
                  </div>
                  {ours && onOpenGame && (
                    <button
                      aria-label={`Open box score for ${name(g.away)} vs ${name(g.home)}`}
                      className="book-row book-final book-final-box"
                      onClick={openBox}
                      ref={saved?.gameId === g.id ? restore : undefined}
                      type="button"
                    >
                      <span>Box</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              </li>
            );
          }

          const team = (id: string, score: number) => (
            <span>
              <strong>
                {name(id)}
                {id === programId ? " · You" : ""}
              </strong>{" "}
              <b>{score}</b>
            </span>
          );
          const content = (
            <>
              <span>
                {team(g.away, g.awayScore)}
                {team(g.home, g.homeScore)}
                <small>{g.note}</small>
              </span>
              {ours && onOpenGame && <span aria-hidden="true">→</span>}
            </>
          );
          return (
            <li key={g.id} className={ours ? "is-user-affiliated" : undefined}>
              {ours && onOpenGame ? (
                <button
                  className="book-row book-final"
                  type="button"
                  ref={saved?.gameId === g.id ? restore : undefined}
                  onClick={openBox}
                >
                  {content}
                </button>
              ) : (
                <div className="book-row book-final">{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

type GamesProps = {
  programs: ProgramView[];
  programId: string;
  onOpenGame: OpenGame;
  onSelectProgram?: SelectProgram;
  seasonId: string;
  dashboard: WeekDashboard;
};
export function NationalGames({
  onLoadPage,
  seasonId,
  ...props
}: GamesProps & { onLoadPage: LoadFinals }) {
  const load = useRef(onLoadPage);
  useEffect(() => {
    load.current = onLoadPage;
  }, [onLoadPage]);
  const back = recapReturn.get(props.dashboard);
  const list =
    back?.seasonId === seasonId && back.scope === "national"
      ? back.list
      : undefined;
  const [cursor, setCursor] = useState<string | null | undefined>(
    list ? null : undefined
  );
  const [page, setPage] = useState<LeagueMemoryPage | undefined>(list?.page);
  const [games, setGames] = useState<Final[]>(list?.games ?? []);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<"loading" | "error" | "ready">(
    list ? "ready" : "loading"
  );
  useEffect(() => {
    if (cursor === null) return;
    let active = true;
    setStatus("loading");
    load
      .current({ kind: "final", seasonId, cursor })
      .then((next) => {
        if (!active) return;
        if (next.selectedSeasonId !== seasonId || next.kind !== "final")
          throw new Error("Unexpected season");
        const results = next.events.map((e) => ({
          id: e.sourceId,
          season: e.seasonId,
          home: e.primaryProgramId,
          away: e.secondaryProgramId!,
          homeScore: e.homeScore!,
          awayScore: e.awayScore!,
          note: "Day " + e.day
        }));
        setGames((old) => (cursor ? [...old, ...results] : results));
        setPage(next);
        setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [seasonId, cursor, attempt]);
  return (
    <section className="dynasty-book" aria-label="National games">
      <h3>Regular-season finals</h3>
      {page && (
        <>
          <small>
            {games.length} of {page.totalEventCount} finals loaded
          </small>
          <Results games={games} scope="national" page={page} {...props} />
        </>
      )}
      {status === "loading" ? (
        <p role="status">Loading finals…</p>
      ) : status === "error" ? (
        <p role="alert">
          Couldn’t load these finals.{" "}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : (
        page?.nextCursor && (
          <button type="button" onClick={() => setCursor(page.nextCursor!)}>
            More finals
          </button>
        )
      )}
    </section>
  );
}

function programFinals(
  dashboard: WeekDashboard,
  detail: HistorySeasonDetail | undefined
): Final[] {
  return detail
    ? detail.games.flatMap((g) =>
        g.status === "final" &&
        g.teamScore !== undefined &&
        g.opponentScore !== undefined
          ? [
              {
                id: g.id,
                season: detail.seasonId,
                home: dashboard.program.id,
                away: g.opponentProgramId,
                homeScore: g.teamScore,
                awayScore: g.opponentScore,
                note: g.roundLabel ?? "Final"
              }
            ]
          : []
      )
    : dashboard.recentGames.flatMap((g) =>
        g.status === "final" &&
        g.teamScore !== undefined &&
        g.opponentScore !== undefined
          ? [
              {
                id: g.gameId,
                season: dashboard.summary.seasonId,
                home: dashboard.program.id,
                away: g.opponentProgramId,
                homeScore: g.teamScore,
                awayScore: g.opponentScore,
                note: g.dateLabel ?? "Day " + g.day
              }
            ]
          : []
      );
}

export function SeasonBests({
  dashboard,
  detail,
  onOpenGame,
  onSelectProgram,
  programs
}: {
  dashboard: WeekDashboard;
  detail: HistorySeasonDetail | undefined;
  onOpenGame: OpenGame;
  onSelectProgram?: SelectProgram;
  programs: ProgramView[];
}) {
  const games = programFinals(dashboard, detail);
  if (!games.length) return null;
  const margin = (g: Final) => g.homeScore - g.awayScore;
  const categories = [
    {
      name: "Most points",
      game: games.toSorted((a, b) => b.homeScore - a.homeScore)[0]
    },
    {
      name: "Fewest allowed",
      game: games.toSorted((a, b) => a.awayScore - b.awayScore)[0]
    },
    {
      name: "Biggest win",
      game: games
        .filter((g) => margin(g) > 0)
        .toSorted((a, b) => margin(b) - margin(a))[0]
    }
  ];
  const highlights = new Map<Final, string[]>();
  for (const { name, game } of categories) {
    if (game) highlights.set(game, [...(highlights.get(game) ?? []), name]);
  }
  return (
    <section className="dynasty-book" aria-label="Season bests">
      <h3>
        {detail?.seasonYear ?? dashboard.summary.seasonYear} · Season bests
      </h3>
      <ol>
        {[...highlights].map(([game, labels]) => {
          const name = labels.join(" · ");
          const opponent = programs.find((p) => p.id === game.away);

          if (onSelectProgram !== undefined) {
            return (
              <li className="season-best-split" key={game.id}>
                <ProgramMark
                  className="book-final-team__mark"
                  decorative
                  displayName={opponent?.displayName ?? "Unknown opponent"}
                  programId={game.away}
                />
                <span className="season-best-split__copy">
                  <strong>{name}</strong>
                  <small className="season-best-split__meta">
                    <SchoolLabel
                      onSelectProgram={onSelectProgram}
                      program={opponent}
                    />
                    <span> · {game.note}</span>
                  </small>
                </span>
                {onOpenGame ? (
                  <button
                    aria-label={`Open box score for ${name} against ${opponent?.displayName ?? "opponent"}`}
                    className="book-row book-final book-final-box"
                    onClick={() => onOpenGame(game.id, game.season)}
                    type="button"
                  >
                    <b>
                      {game.homeScore}–{game.awayScore}
                    </b>
                    <span aria-hidden="true">→</span>
                  </button>
                ) : (
                  <b>
                    {game.homeScore}–{game.awayScore}
                  </b>
                )}
              </li>
            );
          }

          const result = (
            <>
              <span>
                <strong>{name}</strong>
                <small>
                  {opponent?.displayName ?? "Unknown opponent"} · {game.note}
                </small>
              </span>
              <b>
                {game.homeScore}–{game.awayScore}
              </b>
            </>
          );
          return (
            <li key={game.id}>
              {onOpenGame ? (
                <button
                  type="button"
                  className="book-row book-final"
                  onClick={() => onOpenGame(game.id, game.season)}
                >
                  {result}
                </button>
              ) : (
                result
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function ProgramGames({
  dashboard,
  detail,
  ...props
}: Omit<GamesProps, "seasonId"> & {
  detail: HistorySeasonDetail | undefined;
}) {
  const games = programFinals(dashboard, detail);
  const tight = games.filter((g) => Math.abs(g.homeScore - g.awayScore) <= 5);
  const wins = tight.filter((g) => g.homeScore > g.awayScore).length;
  const losses = tight.filter((g) => g.homeScore < g.awayScore).length;
  return (
    <section className="dynasty-book" aria-label="Program games">
      <h3>{detail?.seasonYear ?? dashboard.summary.seasonYear} · Results</h3>
      {tight.length > 0 && (
        <p>
          {wins}–{losses} in games decided by five or fewer points
        </p>
      )}
      <Results games={games} dashboard={dashboard} scope="program" {...props} />
    </section>
  );
}
