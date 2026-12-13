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
export type LoadFinals = (
  input: LeagueMemoryPageInput
) => Promise<LeagueMemoryPage>;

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
    ).length
  };
}

export function DynastyRecords({
  archives,
  program,
  programs,
  scope,
  choose
}: {
  archives: Season[];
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
              <dl>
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
          <h3>National titles by school</h3>
          {champions.length === 0 && (
            <p>The first national champion will appear after the season.</p>
          )}
          <ol>
            {champions.map(([id, years]) => {
              const team = schools.get(id);
              return (
                <li
                  className={
                    id === program.id ? "is-user-affiliated" : undefined
                  }
                  key={id}
                >
                  <ProgramMark
                    displayName={team?.displayName ?? "Unknown program"}
                    programId={id}
                    decorative
                  />
                  <span>
                    <strong>
                      {team?.displayName ?? "Unknown program"}
                      {id === program.id && " · You"}
                    </strong>
                    <small>{years.join(", ")}</small>
                  </span>
                  <b>{years.length}</b>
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
  dashboard,
  program,
  programs,
  scope,
  choose
}: {
  archives: Season[];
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
              competition: i === 0 ? "National champion" : "Secondary champion"
            }
          ]
    )
  );
  const past = archives.filter(
    (s) =>
      s.status === "archived" && s.controlledProgram?.programId === program.id
  );
  return (
    <>
      {scope === "program" && (
        <section className="dynasty-book" aria-label="Program milestones">
          <h3>{dashboard.summary.seasonYear} · Milestones</h3>
          <ol>
            {[20, 30].map((target) => {
              const years = past
                .filter((s) => s.controlledProgram!.wins >= target)
                .map((s) => s.seasonYear);
              const left = Math.max(0, target - dashboard.wins);
              return (
                <li key={target}>
                  <span>
                    <strong>{target}-win season</strong>
                    <small>
                      {years.length
                        ? "Previously · " + years.join(", ")
                        : left === 0
                          ? "First in this dynasty"
                          : "No previous seasons at this mark"}
                    </small>
                  </span>
                  <b>{left === 0 ? "Reached" : left + " to go"}</b>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <section className="dynasty-book" aria-label="Trophy case">
        <h3>
          {scope === "program" ? program.shortName + " · " : ""}Trophy case
        </h3>
        {trophies.length === 0 && (
          <p>
            {scope === "program"
              ? "Win a national or secondary tournament to put a trophy here."
              : "Champions appear after the first completed season."}
          </p>
        )}
        <ol>
          {trophies.map(({ s, id, competition }) => (
            <li
              className={id === program.id ? "is-user-affiliated" : undefined}
              key={s.seasonId + competition}
            >
              <button
                className="book-row"
                type="button"
                onClick={() => choose(s)}
              >
                <b>{s.seasonYear}</b>
                <span>
                  <strong>
                    {schools.get(id)?.displayName ?? "Unknown program"}
                    {id === program.id && " · You"}
                  </strong>
                  <small>{competition}</small>
                </span>
                <span aria-hidden="true">→</span>
              </button>
            </li>
          ))}
        </ol>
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
  onOpenGame
}: {
  dashboard: WeekDashboard;
  scope: Scope;
  page?: LeagueMemoryPage;
  games: Final[];
  programs: ProgramView[];
  programId: string;
  onOpenGame: OpenGame;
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
                  onClick={() => {
                    recapReturn.set(dashboard, {
                      seasonId: g.season,
                      scope,
                      query,
                      close,
                      gameId: g.id,
                      list: page ? { games, page } : undefined
                    });
                    onOpenGame(g.id, g.season);
                  }}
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
  programs
}: {
  dashboard: WeekDashboard;
  detail: HistorySeasonDetail | undefined;
  onOpenGame: OpenGame;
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
