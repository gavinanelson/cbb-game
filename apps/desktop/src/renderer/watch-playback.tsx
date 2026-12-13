import type { LiveGameSessionView } from "@cbb/contracts";
import { useEffectEvent, useLayoutEffect, useState } from "react";
import type { LiveGameRuntimeState } from "./live-game-view.js";
import "./watch-playback.css";

type WatchSession = Pick<
  LiveGameSessionView,
  "period" | "gameClockSeconds" | "home" | "away"
>;

function closeFinish(game: WatchSession) {
  return (
    game.period >= 2 &&
    game.gameClockSeconds <= 120 &&
    Math.abs(game.home.points - game.away.points) <= 6
  );
}

type Playback = {
  sessionId: string;
  resumedPeriod: number;
};

// Keep listening while the bridge is busy. A backgrounded phone must pause
// even when there is no outstanding timer to cancel.
export function scheduleWatchTick(
  speed: number,
  busy: boolean,
  reveal: () => void,
  pause: () => void
) {
  const visibility = () => {
    if (document.hidden) pause();
  };
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", pause);
  const timer = busy ? undefined : window.setTimeout(reveal, 1600 / speed);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pagehide", pause);
  };
}

// A timer reveals exactly one checkpoint. Only a new authoritative snapshot
// can schedule the next one, even if the bridge is slower than the chosen pace.
export function useWatchPlayback(
  session: LiveGameSessionView | undefined,
  status: LiveGameRuntimeState["status"] | undefined,
  advance: ((watchBatches?: 1 | 4) => Promise<void>) | undefined
) {
  const [speed, setSpeed] = useState(1);
  const [playback, setPlayback] = useState<Playback>();
  const ready =
    session?.mode === "watch" &&
    session.status === "ready" &&
    !session.persisted &&
    !!advance &&
    (status === "active" || status === "busy");
  const close = !!session && closeFinish(session);
  const running =
    ready &&
    playback?.sessionId === session.sessionId &&
    (!close || playback.resumedPeriod === session.period);
  const pause = () => setPlayback(undefined);
  const reveal = useEffectEvent(() => {
    if (!running || document.hidden || status !== "active") return;
    void advance?.(1).catch(pause);
  });

  useLayoutEffect(() => {
    if (!playback) return;
    if (!running || document.hidden) {
      pause();
      return;
    }
    return scheduleWatchTick(speed, status === "busy", reveal, pause);
  }, [playback, running, session?.snapshotDigest, speed, status]);

  const controls = ready && (
    <div className="watch-playback">
      <div role="group" aria-label="Watch playback">
        <button
          type="button"
          className="watch-toggle"
          disabled={!running && status === "busy"}
          onClick={() =>
            running
              ? pause()
              : setPlayback({
                  sessionId: session.sessionId,
                  resumedPeriod: close ? session.period : 0
                })
          }
        >
          {running ? "Pause" : "Play"}
        </button>
        {[1, 2, 4, 8].map((rate) => (
          <button
            type="button"
            key={rate}
            aria-pressed={speed === rate}
            aria-label={rate + "× speed"}
            onClick={() => setSpeed(rate)}
          >
            {rate}×
          </button>
        ))}
      </div>
      <small>
        {close && !running
          ? "Close finish. Play to continue or step through the next possession."
          : running && playback.resumedPeriod === session.period && close
            ? "Playing through the finish"
            : "Pauses within six points in the last two minutes."}
      </small>
    </div>
  );
  return { controls, pause, close, running };
}
