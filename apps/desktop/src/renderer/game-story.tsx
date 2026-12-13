import type { GameAnalyticsView } from "@cbb/contracts";
import "./game-story.css";

type Shot = GameAnalyticsView["shotChart"][number];
type Stretch = {
  makes: Shot[];
  attempts: number;
  misses: number;
  points: number;
};

// The play log can be paginated. Only the field-goal chart is complete, so
// report baskets and attempts, never a scoring run that ignores free throws.
function shootingStretch(shots: Shot[], winnerId: string) {
  if (shots.some((s) => s.period == null || s.gameClockSeconds == null)) return;
  let best: Stretch | undefined;
  let current: Stretch | undefined;
  for (const shot of shots.toSorted(
    (a, b) => a.eventSequence - b.eventSequence
  )) {
    if (current?.makes[0]?.period !== shot.period) current = undefined;
    if (shot.teamId !== winnerId) {
      if (shot.made) current = undefined;
      else if (current) current.misses++;
      continue;
    }
    if (!shot.made) {
      if (current) current.attempts++;
      continue;
    }
    current ??= { makes: [], attempts: 0, misses: 0, points: 0 };
    current.makes.push(shot);
    current.attempts++;
    current.points += shot.points;
    if (current.makes.length >= 3 && current.points >= (best?.points ?? 0))
      best = { ...current, makes: [...current.makes] };
  }
  return best;
}

const clock = (seconds: number) =>
  Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");

export function GameStory({ analytics }: { analytics: GameAnalyticsView }) {
  const { game, recap, shotChart } = analytics;
  const homeWon = recap.winnerId === game.home.id;
  const winner = homeWon ? game.home.shortName : game.away.shortName;
  const opponent = homeWon ? game.away.shortName : game.home.shortName;
  const deficit = homeWon ? recap.largestAwayLead : recap.largestHomeLead;
  const run = shootingStretch(shotChart, recap.winnerId);
  const period = run?.makes[0]?.period;
  const players = (homeWon ? analytics.home : analytics.away).players;
  const headline =
    deficit >= 6
      ? winner + " rallied from " + deficit + " down"
      : deficit > 0
        ? winner +
          " won after " +
          recap.leadChanges +
          (recap.leadChanges === 1 ? " lead change" : " lead changes")
        : winner + " never trailed";
  return (
    <details className="coaching-detail game-story">
      <summary aria-label={"Game story · " + headline}>{headline}</summary>
      <p>
        {(deficit === 0 || deficit >= 6) &&
          (recap.leadChanges === 1
            ? "1 lead change"
            : recap.leadChanges + " lead changes") + " · "}
        {recap.topScorerName} led all scorers with {recap.topScorerPoints}.
      </p>
      {run && period && (
        <>
          <strong>
            {period === 1
              ? "1st half"
              : period === 2
                ? "2nd half"
                : "OT " + (period - 2)}
            {" · "}
            {run.points} points from the floor
          </strong>
          <p>
            {winner} shot {run.makes.length} for {run.attempts} while {opponent}{" "}
            {run.misses
              ? "went 0 for " + run.misses
              : "had no field goal attempts"}
            .
          </p>
          {run.makes.map((shot) => (
            <div className="story-basket" key={shot.eventSequence}>
              <time>{clock(shot.gameClockSeconds!)}</time>
              <span>
                {players.find((p) => p.playerId === shot.playerId)
                  ?.displayName ?? winner}
              </span>
              <span>
                {shot.zone === "rim"
                  ? "At rim"
                  : shot.zone === "threePoint"
                    ? "Three"
                    : "Midrange"}
              </span>
            </div>
          ))}
        </>
      )}
    </details>
  );
}
