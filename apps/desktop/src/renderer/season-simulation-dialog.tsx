import { useEffect, useRef } from "react";
import { type SeasonProgress } from "./simulate-season.js";
import "./season-simulation.css";

export interface SeasonRun {
  team: string;
  year: number;
  progress: SeasonProgress;
  phase: "confirm" | "running" | "pausing" | "paused" | "error";
  error?: string;
}

export function SeasonSimulationDialog({
  run,
  onConfirm,
  onPause,
  onClose
}: {
  run: SeasonRun;
  onConfirm: () => void;
  onPause: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  const active = run.phase === "running" || run.phase === "pausing";
  const confirming = run.phase === "confirm";
  const p = run.progress;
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
          ? "Simulate the rest of the season?"
          : run.phase === "error"
            ? "Simulation stopped"
            : run.phase === "paused"
              ? "Season paused"
              : run.phase === "pausing"
                ? "Finishing the current step…"
                : "Simulating season"}
      </h2>
      {confirming ? (
        <p>
          Use Instant for every remaining game, including tournaments. Each
          result saves as you go. You can pause between games and review the
          season before starting {run.year + 1}. Recruiting weeks pass without
          reminders, and unused points expire.
        </p>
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
              <dt>Day</dt>
              <dd>{p.day}</dd>
            </div>
            <div>
              <dt>Games simulated</dt>
              <dd>{p.completed}</dd>
            </div>
          </dl>
          {p.lastFinal && <p>Last result · {p.lastFinal}</p>}
          <p role={run.phase === "error" ? "alert" : "status"}>
            {run.error ??
              (run.phase === "paused"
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
        {confirming && (
          <button
            className="button button--primary"
            type="button"
            onClick={onConfirm}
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
