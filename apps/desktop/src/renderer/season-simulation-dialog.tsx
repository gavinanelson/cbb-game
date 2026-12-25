import { useEffect, useRef, useState } from "react";
import type { WeekDashboard } from "@cbb/contracts";
import { type SeasonProgress, type SimulationPlan } from "./simulate-season.js";
import { slateDate } from "./season-date.js";
import "./season-simulation.css";

export interface SeasonRun {
  gameId?: string;
  team: string;
  year: number;
  progress: SeasonProgress;
  phase: "confirm" | "running" | "pausing" | "paused" | "error";
  error?: string;
}

export function SeasonSimulationDialog({
  run,
  games,
  inOffseason = false,
  defaultProtectRecruiting = false,
  onGame,
  onRecruiting,
  onResult,
  onConfirm,
  onPause,
  onClose
}: {
  run: SeasonRun;
  games: WeekDashboard["upcomingGames"];
  inOffseason?: boolean;
  defaultProtectRecruiting?: boolean;
  onGame: (id: string) => void;
  onResult: (id: string) => void;
  onRecruiting: () => void;
  onConfirm: (plan: SimulationPlan) => void;
  onPause: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const [until, setUntil] = useState<SimulationPlan["until"]>(
    run.gameId ? { gameId: run.gameId } : "review"
  );
  const [protectRecruiting, setProtectRecruiting] = useState(
    defaultProtectRecruiting
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  const active = run.phase === "running" || run.phase === "pausing";
  const confirming = run.phase === "confirm";
  const p = run.progress;
  const stop = run.phase === "paused" ? p.stop : undefined;
  const last = run.phase === "paused" ? p.lastGameId : undefined;
  const before =
    typeof until === "object"
      ? games.findIndex((game) => game.gameId === until.gameId)
      : -1;
  return (
    <dialog
      className="season-sim"
      ref={dialog}
      aria-labelledby="season-sim-title"
      onCancel={(e) => {
        e.preventDefault();
        if (active) onPause();
        else onClose();
      }}
    >
      <div className="section-kicker">
        {run.team} · {run.year}
      </div>
      <h2 id="season-sim-title">
        {confirming
          ? "How far do you want to sim?"
          : run.phase === "error"
            ? "Simulation stopped"
            : run.phase === "paused"
              ? "Season paused"
              : run.phase === "pausing"
                ? "Finishing the current step…"
                : "Simulating season"}
      </h2>
      {confirming ? (
        <>
          <label className="sim-until">
            Stopping point
            <select
              value={typeof until === "object" ? "game-" + until.gameId : until}
              onChange={(e) => {
                const v = e.currentTarget.value;
                if (
                  v === "one" ||
                  v === "five" ||
                  v === "loss" ||
                  v === "review" ||
                  v === "postseason"
                )
                  setUntil(v);
                else setUntil({ gameId: v.slice(5) });
              }}
            >
              <option value="one">After one game</option>
              <option value="five">After five games</option>
              <option value="loss">After the next loss</option>
              <option value="postseason">
                Before the next postseason game
              </option>
              <option value="review">End of season</option>
              {games.length > 0 && (
                <optgroup label="Stop before tipoff">
                  {games.map((g) => (
                    <option key={g.gameId} value={"game-" + g.gameId}>
                      {g.dateLabel ?? "Day " + g.day} ·{" "}
                      {g.venue === "away" ? "at" : "vs"} {g.opponentName}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {inOffseason && (
            <>
              <label className="sim-protect">
                <input
                  type="checkbox"
                  checked={protectRecruiting}
                  onChange={(e) =>
                    setProtectRecruiting(e.currentTarget.checked)
                  }
                />
                Pause for offseason recruiting
              </label>
              <p>
                {protectRecruiting
                  ? "Stop before offseason wave points, visits, or final offers expire."
                  : "Remaining offseason recruiting waves auto-resolve without pausing."}
              </p>
            </>
          )}
          <p>
            {before === 0
              ? "Advance to tipoff without playing this game."
              : before > 0
                ? before +
                  (before === 1 ? " game is" : " games are") +
                  " currently scheduled before tipoff. Instant also plays any matchups added along the way."
                : until === "postseason"
                  ? "Instant saves each final and stops at your next tournament tipoff."
                  : "Instant saves each final. You’ll always stop for season review."}
          </p>
        </>
      ) : (
        <>
          <dl>
            <div>
              <dt>Record</dt>
              <dd>
                {p.wins}–{p.losses}
              </dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{slateDate(p.day, run.year)}</dd>
            </div>
            <div>
              <dt>Games simulated</dt>
              <dd>{p.completed}</dd>
            </div>
          </dl>
          {p.lastFinal && <p>Last result · {p.lastFinal}</p>}
          {last && (
            <button
              className="text-button"
              type="button"
              onClick={() => onResult(last)}
            >
              Open last box score
            </button>
          )}
          <p role={run.phase === "error" ? "alert" : "status"}>
            {run.error ??
              (run.phase === "paused" && !stop
                ? "Your progress is saved. Choose Sim season to continue."
                : p.activity)}
          </p>
        </>
      )}
      <div className="season-sim__actions">
        {!active && (
          <button
            className="button button--secondary"
            type="button"
            onClick={onClose}
          >
            {confirming ? "Cancel" : "Back to Home"}
          </button>
        )}
        {stop === "recruiting" && (
          <button
            type="button"
            className="button button--primary"
            onClick={onRecruiting}
          >
            Review recruiting
          </button>
        )}
        {typeof stop === "object" && (
          <button
            type="button"
            className="button button--primary"
            onClick={() => onGame(stop.gameId)}
          >
            Choose how to play
          </button>
        )}
        {confirming && (
          <button
            className="button button--primary"
            type="button"
            onClick={() =>
              onConfirm({
                until,
                protectRecruiting: inOffseason && protectRecruiting
              })
            }
          >
            Start simulation
          </button>
        )}
        {active && (
          <button
            className="button button--secondary"
            type="button"
            onClick={onPause}
            disabled={run.phase === "pausing"}
          >
            {run.phase === "pausing" ? "Pausing…" : "Pause simulation"}
          </button>
        )}
      </div>
    </dialog>
  );
}
