import { Feed, Plays, ordinal, seasonLabel, streak } from "./program-feed.js";
import { CharacterAvatar } from "./identity-system.js";
import { RatingBadge } from "./data-grammar.js";
import {
  formatPrestigeSummary,
  formatSignedMomentum,
  prestigeMomentumLabel,
  prestigeScore
} from "./prestige.js";
import {
  programTabs,
  useScouting,
  type ProgramTab
} from "./program-scouting.js";
import { ScoutingRoster } from "./scouting-roster.js";
import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";

import { ProgramMark } from "./program-mark.js";
import "./program-dossier-view.css";

export interface ProgramDossierViewProps {
  seasonSummary?: LeagueSnapshotView["summary"] | undefined;
  programs?: readonly ProgramView[];
  tab?: ProgramTab | undefined;
  onTab?: ((tab: ProgramTab) => void) | undefined;
  onOpponent?: (id: string) => void;
  onFinal?: (id: string, season: string) => void;
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  prestige?: number | undefined;
  reputation?:
    | {
        historical_prestige: number;
        momentum?: number | undefined;
        donor_confidence?: number | undefined;
      }
    | undefined;
  onBack: () => void;
  onViewSchedule?: (() => void) | undefined;
  program: ProgramView;
  sourceLabel?: string | undefined;
}

export interface ProgramDossierSnapshot {
  analyticsRank?: number | undefined;
  coachesRank?: number | undefined;
  conferenceLosses?: number | undefined;
  conferenceName: string;
  conferenceSeed?: number | undefined;
  conferenceWins?: number | undefined;
  defense?: number | undefined;
  games?: number | undefined;
  losses?: number | undefined;
  margin?: number | undefined;
  mediaRank?: number | undefined;
  offense?: number | undefined;
  resumeRank?: number | undefined;
  wins?: number | undefined;
}

function pollRank(
  entries: LeagueSnapshotView["polls"][keyof LeagueSnapshotView["polls"]],
  programId: string
): number | undefined {
  return entries.find((entry) => entry.programId === programId)?.rank;
}

export function programDossierSnapshot(
  program: ProgramView,
  league: LeagueSnapshotView | undefined
): ProgramDossierSnapshot {
  const conference = league?.conferences.find(
    (candidate) => candidate.conferenceId === program.conferenceId
  );
  const standing = conference?.entries.find(
    (entry) => entry.programId === program.id
  );
  if (league === undefined || standing === undefined) {
    return { conferenceName: program.conferenceName };
  }
  const games = standing.wins + standing.losses;
  const offense = games === 0 ? undefined : standing.pointsFor / games;
  const defense = games === 0 ? undefined : standing.pointsAgainst / games;
  return {
    analyticsRank:
      league.publishedDay === 0
        ? undefined
        : pollRank(league.polls.analytics, program.id),
    coachesRank: pollRank(league.polls.coaches, program.id),
    conferenceLosses: standing.conferenceLosses,
    conferenceName: conference?.conferenceName ?? program.conferenceName,
    conferenceSeed: standing.seed,
    conferenceWins: standing.conferenceWins,
    defense,
    games,
    losses: standing.losses,
    margin:
      offense === undefined || defense === undefined
        ? undefined
        : offense - defense,
    mediaRank: pollRank(league.polls.media, program.id),
    offense,
    resumeRank:
      league.publishedDay === 0
        ? undefined
        : pollRank(league.polls.tournamentResume, program.id),
    wins: standing.wins
  };
}

function decimal(value: number | undefined, signed = false): string {
  if (value === undefined) return "—";
  const formatted = value.toFixed(1);
  return signed && value > 0 ? `+${formatted}` : formatted;
}

function record(wins: number | undefined, losses: number | undefined): string {
  return wins === undefined || losses === undefined ? "—" : `${wins}–${losses}`;
}

function rank(value: number | undefined): string {
  return value === undefined ? "Not ranked" : `#${value}`;
}

function words(value: string) {
  return value
    .replaceAll("-", " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

export function ProgramDossierView({
  activeProgramId,
  league,
  prestige,
  reputation,
  seasonSummary = league?.summary,
  onBack,
  onViewSchedule,
  program,
  sourceLabel = "Programs",
  programs = [],
  tab = "Feed",
  onTab,
  onOpponent,
  onFinal
}: ProgramDossierViewProps) {
  const s = programDossierSnapshot(program, league);
  const controlled = program.id === activeProgramId;
  const { roster, schedule, stats, retry } = useScouting(
    program.id,
    onTab && seasonSummary?.seasonId,
    seasonSummary?.seasonYear
  );
  const { coach, school, seasons } = roster?.scouting ?? {};
  const resolvedPrestige =
    reputation?.historical_prestige ?? prestige ?? school?.prestige;
  const resolvedMomentum = reputation?.momentum;
  const resolvedDonorConfidence = reputation?.donor_confidence;
  const games = schedule
    ? [...schedule.recentGames, ...schedule.upcomingGames].sort(
        (a, b) => a.day - b.day
      )
    : [];
  const summary = tab === "Feed";
  const bio = tab === "School" || tab === "Coaches" || tab === "History";
  const run = streak(schedule?.recentGames ?? []);
  const quadrants = roster?.scouting?.quadrants;
  const needsGames = summary || tab === "Schedule" || tab === "Plays";
  const failed =
    (needsGames && schedule === null) ||
    roster === null ||
    ((summary || tab === "Players") && stats === null);
  const loading =
    (needsGames && schedule === undefined) || roster === undefined;
  const season = seasonSummary?.seasonYear;
  return (
    <article
      aria-labelledby="program-dossier-title"
      className="program-dossier"
      data-program-id={program.id}
    >
      <nav
        aria-label="Program dossier breadcrumb"
        className="scout-section-title"
      >
        <button type="button" onClick={onBack}>
          ← Back to {sourceLabel}
        </button>
        {onTab && season ? (
          <button
            type="button"
            className="scout-season"
            aria-label="Season history"
            onClick={() => onTab("History")}
          >
            {seasonLabel(season)} ▾
          </button>
        ) : (
          <span>{season ?? "Current"} season</span>
        )}
      </nav>
      <header
        className={"scout-team" + (controlled ? " is-user-affiliated" : "")}
      >
        <ProgramMark
          decorative
          programId={program.id}
          displayName={program.displayName}
          className="scout-mark"
        />
        <div>
          <h1 id="program-dossier-title">{program.displayName}</h1>
          <p>
            {record(s.wins, s.losses)}
            {run && " · " + run} ·{" "}
            {s.games && s.conferenceSeed ? ordinal(s.conferenceSeed) + " " : ""}
            {s.conferenceName}
            {controlled ? " · Your team" : ""}
          </p>
          {resolvedPrestige !== undefined && (
            <p className="scout-prestige">
              <span>{formatPrestigeSummary(resolvedPrestige)}</span>
              <RatingBadge
                label="Prestige"
                value={prestigeScore(resolvedPrestige)}
              />
              {resolvedMomentum !== undefined && (
                <span>· {prestigeMomentumLabel(resolvedMomentum)}</span>
              )}
            </p>
          )}
          {onTab && (
            <button
              type="button"
              className="scout-bio"
              onClick={() => onTab(bio ? "Feed" : "School")}
            >
              {bio ? "Team feed" : "View bio"} ›
            </button>
          )}
        </div>
        {onViewSchedule && (
          <button type="button" onClick={onViewSchedule}>
            View schedule
          </button>
        )}
      </header>
      {onTab && quadrants && (
        <dl
          className="scout-quadrants"
          aria-label="Regular-season quadrant records"
        >
          {quadrants.slice(0, 3).map(([wins, losses], index) => (
            <div key={index}>
              <dt>Quad {index + 1}</dt>
              <dd>{record(wins, losses)}</dd>
            </div>
          ))}
        </dl>
      )}
      {onTab && (
        <nav className="scout-tabs" aria-label="Program pages">
          {(bio ? programTabs.slice(4) : programTabs.slice(0, 4)).map((t) => (
            <button
              key={t}
              type="button"
              aria-current={tab === t ? "page" : undefined}
              onClick={() => onTab(t)}
            >
              {t}
            </button>
          ))}
        </nav>
      )}
      {failed && (
        <p role="alert">
          Couldn’t load{" "}
          {schedule === null && needsGames
            ? "schedule"
            : roster === null
              ? "program details"
              : "season statistics"}
          .{" "}
          <button type="button" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {onTab && loading && <p role="status">Loading {tab.toLowerCase()}…</p>}
      {tab === "Plays" && schedule && roster?.scouting && (
        <Plays schedule={schedule} ids={roster.scouting.boxScoreIds} />
      )}
      {summary && (
        <div className="scout-summary">
          {onTab && onOpponent && onFinal && (
            <Feed
              program={program}
              programs={programs}
              league={league}
              stats={stats ?? undefined}
              schedule={schedule ?? undefined}
              roster={roster ?? undefined}
              activeProgramId={activeProgramId}
              onOpponent={onOpponent}
              onFinal={onFinal}
            />
          )}
          <div>
            {roster && (
              <ScoutingRoster
                summary
                roster={roster}
                stats={stats ?? undefined}
                schedule={schedule ?? undefined}
                onRoster={() => onTab?.("Players")}
              />
            )}
            <section className="scout-overview">
              <h2>Season at a glance</h2>
              {s.games === undefined ? (
                <p>
                  No current standings row — no record or scoring rate has been
                  inferred.
                </p>
              ) : (
                <>
                  <p>
                    {s.conferenceSeed &&
                      "#" +
                        s.conferenceSeed +
                        " in " +
                        s.conferenceName +
                        " · "}
                    {s.games} games ·{" "}
                    {record(s.conferenceWins, s.conferenceLosses)} in conference
                  </p>
                  {!onTab && (
                    <dl className="scout-rates">
                      {[
                        ["Scored", decimal(s.offense)],
                        ["Allowed", decimal(s.defense)],
                        ["Margin", decimal(s.margin, true)]
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label} / G</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </>
              )}
              <dl className="scout-facts">
                {resolvedPrestige !== undefined && (
                  <div>
                    <dt>Program prestige</dt>
                    <dd className="scout-prestige-value">
                      <span>{formatPrestigeSummary(resolvedPrestige)}</span>
                      <RatingBadge
                        label="Prestige"
                        value={prestigeScore(resolvedPrestige)}
                      />
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Media poll</dt>
                  <dd>{rank(s.mediaRank)}</dd>
                </div>
                <div>
                  <dt>Coaches poll</dt>
                  <dd>{rank(s.coachesRank)}</dd>
                </div>
                <div>
                  <dt>Analytics</dt>
                  <dd>{rank(s.analyticsRank)}</dd>
                </div>
                <div>
                  <dt>Tournament résumé</dt>
                  <dd>{rank(s.resumeRank)}</dd>
                </div>
                {coach && (
                  <div>
                    <dt>Head coach</dt>
                    <dd>
                      <button type="button" onClick={() => onTab?.("Coaches")}>
                        {coach.name}
                      </button>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Home court</dt>
                  <dd>
                    {program.arenaName} ·{" "}
                    {program.arenaCapacity.toLocaleString("en-US")}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      )}
      {tab === "Players" && roster && (
        <ScoutingRoster
          roster={roster}
          stats={stats ?? undefined}
          schedule={schedule ?? undefined}
          onRoster={() => onTab?.("Players")}
        />
      )}
      {tab === "Schedule" && schedule && (
        <section>
          <h2>Season schedule</h2>
          {!games.length && <p>No games scheduled this season.</p>}
          {games.map((game) => (
            <div
              className={
                "scout-game" +
                (game.opponentProgramId === activeProgramId
                  ? " is-user-affiliated"
                  : "")
              }
              key={game.gameId}
            >
              <span>{game.dateLabel ?? "Day " + game.day}</span>
              <button
                type="button"
                onClick={() => onOpponent?.(game.opponentProgramId)}
              >
                <ProgramMark
                  decorative
                  programId={game.opponentProgramId}
                  displayName={game.opponentName}
                />
                <span>
                  {game.venue === "away" ? "at " : "vs "}
                  {game.opponentName}
                  {game.opponentProgramId === activeProgramId && (
                    <small>Your team</small>
                  )}
                  {game.eventName && <small>{game.eventName}</small>}
                </span>
              </button>
              {game.teamScore !== undefined &&
              game.opponentScore !== undefined ? (
                roster?.scouting?.boxScoreIds.includes(game.gameId) ? (
                  <button
                    type="button"
                    onClick={() =>
                      onFinal?.(game.gameId, schedule.summary.seasonId)
                    }
                  >
                    {game.teamScore > game.opponentScore ? "W" : "L"}{" "}
                    {game.teamScore}–{game.opponentScore}
                  </button>
                ) : (
                  <span>
                    {game.teamScore > game.opponentScore ? "W" : "L"}{" "}
                    {game.teamScore}–{game.opponentScore}
                    <small>Score only</small>
                  </span>
                )
              ) : (
                <span>{words(game.venue)}</span>
              )}
            </div>
          ))}
        </section>
      )}
      {tab === "Coaches" &&
        roster &&
        (coach ? (
          <section>
            <div className="scout-coach">
              <CharacterAvatar
                identityKey={coach.id}
                name={coach.name}
                role="coach"
                size="card"
                colors={{
                  primary: program.primaryColor,
                  secondary: program.secondaryColor
                }}
              />
              <div>
                <span>Head coach</span>
                <h2>{coach.name}</h2>
              </div>
            </div>
            <dl className="scout-facts">
              <div>
                <dt>Preferred offense</dt>
                <dd>{words(coach.offense)}</dd>
              </div>
              <div>
                <dt>Preferred defense</dt>
                <dd>{words(coach.defense)}</dd>
              </div>
              <div>
                <dt>Pace</dt>
                <dd>{words(coach.pace)}</dd>
              </div>
              {Object.entries(coach.ratings).map(([key, value]) => (
                <div key={key}>
                  <dt>{words(key)}</dt>
                  <dd>
                    <RatingBadge label={words(key)} value={value} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : (
          <p>No head coach is assigned to {program.shortName}.</p>
        ))}
      {tab === "School" && (
        <section>
          <h2>{program.arenaName}</h2>
          <p>{program.arenaLocation}</p>
          <dl className="scout-facts">
            <div>
              <dt>Capacity</dt>
              <dd>{program.arenaCapacity.toLocaleString("en-US")}</dd>
            </div>
            <div>
              <dt>Conference</dt>
              <dd>{s.conferenceName}</dd>
            </div>
            <div>
              <dt>Roster size</dt>
              <dd>{program.rosterCount}</dd>
            </div>
            {resolvedPrestige !== undefined && (
              <div>
                <dt>Program prestige</dt>
                <dd className="scout-prestige-value">
                  <span>{formatPrestigeSummary(resolvedPrestige)}</span>
                  <RatingBadge
                    label="Prestige"
                    value={prestigeScore(resolvedPrestige)}
                  />
                </dd>
              </div>
            )}
            {resolvedMomentum !== undefined && (
              <div>
                <dt>Momentum</dt>
                <dd>
                  {prestigeMomentumLabel(resolvedMomentum)} (
                  {formatSignedMomentum(resolvedMomentum)})
                </dd>
              </div>
            )}
            {resolvedDonorConfidence !== undefined && (
              <div>
                <dt>Donor confidence</dt>
                <dd>
                  <RatingBadge
                    label="Donor confidence"
                    value={prestigeScore(resolvedDonorConfidence)}
                  />
                </dd>
              </div>
            )}
          </dl>
          {school && (
            <>
              <h2>Facilities</h2>
              <dl className="scout-facts">
                {school.facilities.map((f) => (
                  <div key={f.category}>
                    <dt>{words(f.category)}</dt>
                    <dd>Level {f.level}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
      )}
      {tab === "History" && seasons && (
        <section>
          <h2>Season records</h2>
          <dl className="scout-facts">
            {!seasons.some((row) => row.year === season) && (
              <div>
                <dt>{season} · Current</dt>
                <dd>{record(s.wins, s.losses)}</dd>
              </div>
            )}
            {seasons.map((row) => (
              <div key={row.year}>
                <dt>
                  {row.year}
                  {row.champion
                    ? " · National champion"
                    : row.secondaryChampion
                      ? " · Secondary champion"
                      : row.nationalBid
                        ? " · National tournament"
                        : ""}
                </dt>
                <dd>{record(row.wins, row.losses)}</dd>
              </div>
            ))}
          </dl>
          {!seasons.length && (
            <p>
              Past records and tournament appearances will appear after the
              first season is archived.
            </p>
          )}
        </section>
      )}
    </article>
  );
}
