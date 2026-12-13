import type {
  LeagueSnapshotView,
  ProgramView,
  TournamentHistoryView
} from "@cbb/contracts";
import { useLayoutEffect, useState } from "react";
import { ProgramMark } from "./program-mark.js";
import "./selection-watch.css";

type Projection = NonNullable<TournamentHistoryView["projection"]>;
type Team = Projection["teams"][number];
type Entry = LeagueSnapshotView["polls"]["media"][number];
type Poll = keyof LeagueSnapshotView["polls"];
type ProgramAction = ((id: string) => void) | undefined;

export function slateDate(day: number, year: number): string {
  // Later seasons reuse the 2026 schedule offsets.
  return new Date(Date.UTC(year, 10, 1 + day - 160)).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", timeZone: "UTC" }
  );
}

function school(
  program: ProgramView | undefined,
  open: ProgramAction,
  pinned = false
) {
  if (!program) return <strong>Unknown program</strong>;
  const name = (
    <>
      <ProgramMark
        decorative
        displayName={program.displayName}
        programId={program.id}
      />
      <strong>{program.shortName}</strong>
    </>
  );
  return open ? (
    <button
      id={pinned ? undefined : "watch-" + program.id}
      type="button"
      className="watch-school"
      onClick={() => open(program.id)}
      aria-label={`Open ${program.displayName} program`}
    >
      {name}
    </button>
  ) : (
    <span className="watch-school">{name}</span>
  );
}

const standing = (line: [number, number]) => line.join("–");
const movement = (before: number | undefined, now: number) =>
  before === undefined
    ? "New"
    : before === now
      ? "Even"
      : before > now
        ? `Up ${before - now}`
        : `Down ${now - before}`;

function shifts(current: Team["sheet"], before?: Team["sheet"]) {
  if (!before) return null;
  const changes = [
    ["Q1 wins", before.quadrants[0][0], current.quadrants[0][0]],
    [
      "Q3/4 losses",
      before.quadrants[2][1] + before.quadrants[3][1],
      current.quadrants[2][1] + current.quadrants[3][1]
    ],
    ["Power rank", before.powerRank, current.powerRank],
    ["Schedule rank", before.scheduleRank, current.scheduleRank],
    ["Wins above bubble", before.bubbleTenths / 10, current.bubbleTenths / 10]
  ] as const;
  const labels = changes
    .filter(([, a, b]) => a !== b)
    .map(([name, a, b]) => `${name} ${a} → ${b}`);
  return labels.length ? <p>{labels.join(" · ")}</p> : null;
}

// Retain the comparison when a dossier temporarily unmounts the route.
// A new league snapshot starts fresh, including after a save switch.
const returnTo = new WeakMap<object, { button: string; sort: string }>();
function useProgramReturn(key: object, open: ProgramAction, sort: string) {
  useLayoutEffect(() => {
    const saved = returnTo.get(key);
    if (!saved) return;
    returnTo.delete(key);
    const button = document.getElementById(saved.button);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "center" });
  }, [key]);
  return (
    open &&
    ((id: string) => {
      returnTo.set(key, { button: "watch-" + id, sort });
      open(id);
    })
  );
}

function Evidence({ sheet }: { sheet: Team["sheet"] }) {
  return (
    <div className="watch-evidence">
      {sheet.quadrants.map((line, i) => (
        <span key={i}>
          Q{i + 1} <b>{standing(line)}</b>
        </span>
      ))}
      <span>
        Away / neutral <b>{standing(sheet.awayNeutral)}</b>
      </span>
      <span>
        Schedule <b>#{sheet.scheduleRank}</b>
      </span>
      <span>
        Power <b>#{sheet.powerRank}</b>
      </span>
      <span>
        Est. wins above bubble <b>{(sheet.bubbleTenths / 10).toFixed(1)}</b>
      </span>
    </div>
  );
}

export function WeeklyBoard({
  poll,
  kind,
  day,
  programs,
  active,
  open,
  bracketology,
  year
}: {
  poll: Entry[];
  kind: Poll;
  day: number;
  programs: Map<string, ProgramView>;
  active: string | undefined;
  open: ProgramAction;
  bracketology: (() => void) | undefined;
  year: number;
}) {
  const [sort, setSort] = useState(returnTo.get(poll)?.sort ?? "rank");
  const select = useProgramReturn(poll, open, sort);
  const model = kind === "analytics" || kind === "tournamentResume";
  const owned = poll.find((e) => e.programId === active);
  const value = (e: Entry) =>
    sort === "wins"
      ? -(e.record?.[0] ?? 0)
      : sort === "schedule"
        ? (e.sheet?.scheduleRank ?? 0)
        : e.rank;
  const ready = day > 0 || !model;
  return (
    <div className="selection-watch">
      <div className="watch-options">
        {ready && (
          <strong>
            {owned
              ? `Your team · No. ${owned.rank}`
              : "Your team · Outside top 25"}
          </strong>
        )}
        {bracketology && (
          <button type="button" className="text-button" onClick={bracketology}>
            View bracketology
          </button>
        )}
      </div>
      {!ready ? (
        <p>
          The first results board publishes Nov 9 after opening week. Check
          Media or Coaches for the preseason top 25.
        </p>
      ) : (
        <>
          {day > 0 && (
            <label className="watch-sort">
              Sort by{" "}
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="rank">Rank</option>
                <option value="wins">Wins</option>
                <option value="schedule">Schedule strength</option>
              </select>
            </label>
          )}
          <ol aria-label="National top 25">
            {[...poll]
              .sort((a, b) => value(a) - value(b))
              .map((e) => {
                const yours = e.programId === active;
                return (
                  <li
                    key={e.programId}
                    className={yours ? "is-user-affiliated" : undefined}
                    data-user-affiliation={yours || undefined}
                  >
                    <div className="watch-line">
                      <b>{e.rank}</b>
                      {school(programs.get(e.programId), select)}
                      {e.record && <span>{standing(e.record)}</span>}
                      <strong>
                        {day === 0
                          ? year === 2026
                            ? `${e.scoreBasisPoints} pts`
                            : ""
                          : model && day === 168
                            ? "First"
                            : movement(e.previousRank, e.rank)}
                      </strong>
                    </div>
                    {yours && <small>Your team</small>}
                    {e.sheet && e.week && (
                      <details>
                        <summary>
                          Week {standing(e.week)} · Q1{" "}
                          {standing(e.sheet.quadrants[0])} · Schedule #
                          {e.sheet.scheduleRank}
                        </summary>
                        <p>
                          {e.previousRank
                            ? `Previously No. ${e.previousRank}. `
                            : ""}
                          Model score {e.scoreBasisPoints}.{" "}
                          {e.week[0] + e.week[1] === 0
                            ? "Idle this week. Opponent results and other teams can change rank."
                            : "Opponent results can change the value of earlier games."}
                        </p>
                        {shifts(e.sheet, e.priorSheet)}
                        <Evidence sheet={e.sheet} />
                      </details>
                    )}
                  </li>
                );
              })}
          </ol>
        </>
      )}
    </div>
  );
}

const qualification = {
  clinched: "Automatic bid secured",
  projected: "Projected auto bid",
  atLarge: "At-large",
  out: "Outside field",
  ineligible: "Ineligible"
};
function change(team: Team) {
  const before = team.previous;
  if (!before || !team.rank || !before.rank) return null;
  const results = `${team.wins - before.wins}–${team.losses - before.losses}`;
  const line =
    before.seed === team.seed
      ? movement(before.rank, team.rank) + " in résumé"
      : before.seed === undefined
        ? "Into field"
        : team.seed === undefined
          ? "Out of field"
          : `Seed ${before.seed} → ${team.seed}`;
  return `${line} · ${results} since Sunday`;
}

export function SelectionWatch({
  projection,
  active,
  programs,
  open,
  onRankings,
  year
}: {
  year: number;
  projection: Projection;
  active: string;
  programs: ProgramView[];
  open: ProgramAction;
  onRankings: () => void;
}) {
  const [view, setView] = useState(returnTo.get(projection)?.sort ?? "bubble");
  const select = useProgramReturn(projection, open, view);
  const { teams, day } = projection;
  const byId = new Map(programs.map((p) => [p.id, p]));
  const mine = teams.find((t) => t.programId === active);
  const field = teams.filter((t) => t.seed !== undefined);
  const automatic = field.filter((t) => t.bid !== "atLarge").length;
  function row(t: Team, pinned = false) {
    const yours = t.programId === active;
    return (
      <li
        key={t.programId}
        className={yours ? "is-user-affiliated" : undefined}
        data-user-affiliation={yours || undefined}
      >
        <div className="watch-line">
          <b>{t.seed ? `#${t.seed}` : "—"}</b>
          {school(byId.get(t.programId), select, pinned)}
          <strong>
            {t.wins}–{t.losses}
          </strong>
        </div>
        <small>
          {yours ? "Your team · " : ""}
          {qualification[t.bid]}
          {t.opening ? " · Opening round" : ""}
          {t.bubble === "in"
            ? " · Last four in"
            : t.bubble === "out"
              ? " · First four out"
              : ""}
        </small>
        {change(t) && <p>{change(t)}</p>}
        <details open={pinned}>
          <summary>
            {t.rank ? `Résumé #${t.rank}` : "Team sheet"} · Q1{" "}
            {standing(t.sheet.quadrants[0])} · Schedule #{t.sheet.scheduleRank}
          </summary>
          {shifts(t.sheet, t.previous?.sheet)}
          <Evidence sheet={t.sheet} />
          {t.rank && (
            <p>
              Selection score {t.score}/1000
              {t.previous?.rank ? ` · Previously #${t.previous.rank}` : ""}
            </p>
          )}
        </details>
      </li>
    );
  }
  const group = (label: string, list: Team[]) => (
    <section key={label}>
      <h4>{label}</h4>
      <ol>{list.map((t) => row(t))}</ol>
    </section>
  );
  return (
    <div className="selection-watch">
      <div className="watch-options">
        <h3>Bracketology · {day < 160 ? "Preseason" : slateDate(day, year)}</h3>
        <button className="text-button" type="button" onClick={onRankings}>
          Rankings
        </button>
      </div>
      {!mine ? (
        <p>
          Projections start Dec 1 once games are final. The field updates as
          results come in.
        </p>
      ) : (
        <>
          <p>
            Projected field of {field.length} · {automatic} automatic ·{" "}
            {field.length - automatic} at-large
          </p>
          <ol aria-label="Your projection">{row(mine, true)}</ol>
          <div className="watch-switch">
            {(["bubble", "field", "all"] as const).map((key, i) => (
              <button
                type="button"
                key={key}
                aria-pressed={view === key}
                onClick={() => setView(key)}
              >
                {["Bubble", "Seed lines", "All teams"][i]}
              </button>
            ))}
          </div>
          <details>
            <summary>How bids and movement work</summary>
            <p>
              Eligible conference leaders stand in for champions. Ties go to the
              stronger résumé. Conference tournament results replace eliminated
              teams and lock in automatic bids. An upset can cost the last
              at-large team a spot.
            </p>
            <p>
              The model weighs wins above an estimated bubble team’s expected
              total, quality wins, adjusted margins, schedule, losses, road and
              neutral results and conference record. Q1 is the toughest group of
              opponents. Cutoffs depend on venue and update with opponent
              strength.
            </p>
            <p>
              The lowest 12 from each bid path play in the opening round.{" "}
              {projection.previousDay !== undefined &&
                `Changes are since ${slateDate(projection.previousDay, year)}. A seed can shift when other teams play or a projected bid changes.`}
            </p>
          </details>
          {view === "bubble" ? (
            <>
              {group(
                "Last four in",
                teams.filter((t) => t.bubble === "in")
              )}
              {group(
                "First four out",
                teams.filter((t) => t.bubble === "out")
              )}
              {group(
                "Next four out",
                teams.filter((t) => t.bid === "out" && !t.bubble).slice(0, 4)
              )}
            </>
          ) : view === "field" ? (
            Array.from({ length: 16 }, (_, i) =>
              group(
                `No. ${i + 1} seeds`,
                field.filter((t) => t.seed === i + 1)
              )
            )
          ) : (
            group("National résumé order", teams)
          )}
        </>
      )}
    </div>
  );
}
