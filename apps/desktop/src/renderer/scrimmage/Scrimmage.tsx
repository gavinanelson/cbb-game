import { TouchCourt, resetTouch } from "./TouchCourt.js";
import { CONTRACT_VERSION } from "@cbb/contracts";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRendererRequestId } from "../request-id.js";
import { divisionOneSchool, ProgramMark } from "../program-mark.js";
import { Game, idle, lineup } from "./game.js";
import {
  courtControls,
  currentPad,
  keys,
  playstation,
  readControls
} from "./input.js";
import { clockText, periodText, shotText, type HalfMinutes } from "./timing.js";
import { courtAudio } from "./audio.js";
import type { createView } from "./view.js";
import type { ProgramView } from "@cbb/contracts";
import "./court.css";

type Screen =
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "break"
  | "timeout"
  | "final"
  | "error";
type Device = "keyboard" | "Xbox" | "PlayStation";
function buttons(device: Device) {
  switch (device) {
    case "Xbox":
      return ["LS", "RT", "A", "X", "B", "Y", "LT", "RS", "Menu"] as const;
    case "PlayStation":
      return ["L", "R2", "×", "□", "○", "△", "L2", "R", "Options"] as const;
    default:
      return [
        "WASD",
        "Shift",
        "J",
        "Space",
        "K",
        "I",
        "F",
        "Q / E",
        "Esc"
      ] as const;
  }
}
async function fetchRoster(programId: string) {
  const { roster } = await window.cbb!.getProgramRoster({
    contractVersion: CONTRACT_VERSION,
    requestId: createRendererRequestId("court", "five"),
    programId
  });
  if (roster.program.id !== programId)
    throw new Error("The selected roster changed. Reopen the matchup.");
  return roster;
}

export function Scrimmage({
  programId,
  opponentId,
  away
}: {
  programId: string;
  opponentId: string;
  away: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) return;
    let frame = 0,
      last = true;
    function listen() {
      const pad = currentPad();
      if (!pad) {
        frame = 0;
        last = true;
        return;
      }
      const pressed = !!pad.buttons[9]?.pressed;
      if (
        pressed &&
        !last &&
        document.hasFocus() &&
        !document.querySelector("dialog[open]")
      ) {
        frame = 0;
        setOpen(true);
        return;
      }
      last = pressed;
      frame = requestAnimationFrame(listen);
    }
    function start() {
      if (!frame && currentPad()) {
        frame = requestAnimationFrame(listen);
      }
    }
    start();
    window.addEventListener("gamepadconnected", start);
    return () => {
      window.removeEventListener("gamepadconnected", start);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        title="Practice with both lineups without changing your record. Press Menu or Options on a controller."
        className="court-entry"
        onClick={() => setOpen(true)}
      >
        5-on-5 scrimmage
      </button>
      {open &&
        createPortal(
          <Court
            programId={programId}
            opponentId={opponentId}
            away={away}
            onExit={() => setOpen(false)}
          />,
          document.body
        )}
    </>
  );
}
function Court({
  programId,
  opponentId,
  away,
  onExit
}: {
  programId: string;
  opponentId: string;
  away: boolean;
  onExit: () => void;
}) {
  const touch = useRef(resetTouch());
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [teams, setTeams] = useState<ProgramView[]>([]);
  const [screen, setScreen] = useState<Screen>("loading");
  const [device, setDevice] = useState<Device>("keyboard");
  const [error, setError] = useState("");
  const [hud, setHud] = useState({
    a: 0,
    b: 0,
    clock: "30",
    gameClock: "20:00",
    period: 1,
    timeouts: 6,
    timeout: null as number | null,
    attacking: true,
    message: "",
    name: ""
  });
  const [minutes, setMinutes] = useState<HalfMinutes>(20);
  const [reason, setReason] = useState("");
  const [baseline, setBaseline] = useState(true);
  const [muted, setMuted] = useState(false);
  const actions = useRef({
    toggle: () => {},
    length: (_minutes: HalfMinutes) => {},
    mute: () => {},
    camera: () => {}
  });
  const close = useRef(onExit);
  close.current = onExit;
  useEffect(() => {
    if (screen !== "playing") {
      dialog.current
        ?.querySelector<HTMLButtonElement>(".court-go")
        ?.focus({ preventScroll: true });
    }
  }, [screen]);
  useEffect(() => {
    const modal = dialog.current!,
      surface = canvas.current!;
    modal.showModal();
    let cancelled = false,
      frame = 0,
      state: Screen = "loading",
      lastTime = 0,
      timeoutEnd = 0;
    let view: ReturnType<typeof createView> | undefined, game: Game | undefined;
    let audio: ReturnType<typeof courtAudio> | undefined,
      mute = false;
    const held = new Set<string>();
    // Preserve taps shorter than a frame, including pump fakes and icon selections.
    const tapped = new Set<string>();
    let length: HalfMinutes = 20,
      coachHeld = false,
      cameraHeld = false,
      trailing = true,
      selectHeld = false,
      lastPad = idle,
      connected = false,
      disconnectedDuringTimeout = false,
      deviceName: Device = "keyboard",
      prevHud = "";
    function change(next: Screen, why = "") {
      held.clear();
      tapped.clear();
      touch.current = resetTouch();
      state = next;
      setScreen(next);
      setReason(why);
      if (next === "paused") audio?.suspend();
      if (next === "playing") {
        lastTime = 0;
        surface.focus({ preventScroll: true });
      } else modal.querySelector<HTMLElement>(".court-break")?.scrollTo(0, 0);
    }
    function callTime(coach: boolean) {
      if (state !== "playing" || !game) return;
      game.requestTimeout(coach);
      if (game.timeout) {
        disconnectedDuringTimeout = false;
        timeoutEnd = performance.now() + game.timeout * 1000;
        change("timeout");
      }
    }
    function toggle() {
      if (!game) return;
      if (state === "playing") {
        change("paused");
        return;
      }
      if (state !== "loading" && state !== "error") {
        if (state === "ready" || state === "final") game.restart(length);
        if (state === "break") game.nextPeriod();
        if (state === "timeout") game.timeout = null;
        if (!mute && typeof AudioContext !== "undefined") {
          audio ??= courtAudio();
          audio.resume();
        }
        game.sync(readControls(held, currentPad()));
        change("playing");
      }
    }
    actions.current = {
      toggle,
      length: (value) => {
        length = value;
        setMinutes(value);
      },
      camera: () => {
        trailing = !trailing;
        setBaseline(trailing);
        view?.render(0, deviceName, trailing);
      },
      mute: () => {
        mute = !mute;
        setMuted(mute);
      }
    };
    function pause() {
      held.clear();
      tapped.clear();
      if (state === "playing") change("paused", "Window inactive");
    }
    function key(event: KeyboardEvent) {
      if (
        !keys.has(event.code) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const down = event.type === "keydown";
      if (!down) {
        held.delete(event.code);
        return;
      }
      if (
        state === "playing" &&
        (event.code === "KeyT" || event.code === "KeyV")
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) callTime(event.code === "KeyV");
        return;
      }
      if (event.code === "KeyC") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) actions.current.camera();
        return;
      }
      if (event.code === "Escape" || event.code === "KeyP") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          if (
            event.code === "Escape" &&
            state !== "playing" &&
            state !== "paused" &&
            state !== "break" &&
            state !== "timeout"
          )
            close.current();
          else toggle();
        }
        return;
      }
      if (
        event.target instanceof HTMLButtonElement &&
        (event.code === "Enter" || event.code === "Space")
      )
        return;
      if (state !== "playing") {
        if (
          !event.repeat &&
          (event.code === "Enter" || event.code === "Space")
        ) {
          event.preventDefault();
          toggle();
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      held.add(event.code);
      if (!event.repeat) tapped.add(event.code);
    }
    function fail(e: unknown) {
      if (cancelled) return;
      setError(e instanceof Error ? e.message : "Could not load the court.");
      change("error");
    }
    function lost() {
      fail(
        new Error(
          "The 3D graphics connection was lost. Return to the matchup and reopen the court."
        )
      );
    }
    function loop(now: number) {
      if (cancelled || state === "error") return;
      const elapsed = lastTime ? Math.min(0.5, (now - lastTime) / 1000) : 0;
      lastTime = now;
      const pad = currentPad(),
        input = readControls(
          tapped.size || touch.current.keys.size || touch.current.taps.size
            ? new Set([
                ...held,
                ...tapped,
                ...touch.current.keys,
                ...touch.current.taps
              ])
            : held,
          pad
        );
      if (touch.current.x || touch.current.z) {
        input.x = touch.current.x;
        input.z = touch.current.z;
      }
      touch.current.taps.clear();
      tapped.clear();
      const name = pad
        ? playstation(pad)
          ? "PlayStation"
          : "Xbox"
        : "keyboard";
      if (deviceName !== name) {
        setDevice(name);
        deviceName = name;
      }
      if (connected && !pad && state === "playing")
        change("paused", "Controller disconnected");
      if (connected && !pad && state === "timeout")
        disconnectedDuringTimeout = true;
      const fresh = !!pad && !connected;
      connected = !!pad;
      const wasPlaying = state === "playing";
      if (pad && !fresh && document.hasFocus()) {
        if (!wasPlaying && pad.buttons[12]?.pressed && !cameraHeld)
          actions.current.camera();
        cameraHeld = !!pad.buttons[12]?.pressed;
        if (state === "ready") {
          if (pad.buttons[14]?.pressed) actions.current.length(20);
          if (pad.buttons[15]?.pressed) actions.current.length(10);
        }
        if (pad.buttons[8]?.pressed && !selectHeld) {
          if (wasPlaying) callTime(false);
          else actions.current.mute();
        }
        if (wasPlaying && pad.buttons[13]?.pressed && !coachHeld)
          callTime(true);
        coachHeld = !!pad.buttons[13]?.pressed;
        selectHeld = !!pad.buttons[8]?.pressed;
        if (!wasPlaying && input.bounce && !lastPad.bounce) {
          close.current();
          return;
        }
        if (
          (input.pause && !lastPad.pause) ||
          (!wasPlaying && input.pass && !lastPad.pass)
        )
          toggle();
      }
      lastPad = input;
      if (view && game) {
        if (wasPlaying && state === "playing") {
          const controls = courtControls(input, trailing, game.attacking);
          const substeps = Math.max(1, Math.ceil(elapsed * 120));
          for (let i = 0; i < substeps; i++)
            game.tick(elapsed / substeps, controls);
          if (game.winner !== null) change("final");
          else if (game.intermission) change("break");
        }
        if (state === "timeout" && now >= timeoutEnd) {
          game.timeout = null;
          if (document.hasFocus() && !disconnectedDuringTimeout) toggle();
          else change("paused", "Timeout ended");
        }
        const next = {
          a: game.scores[0],
          b: game.scores[1],
          clock: shotText(game.shotClock),
          gameClock: clockText(game.remaining),
          period: game.period,
          timeouts: game.shortTimeouts + game.fullTimeouts,
          timeout: game.timeout
            ? Math.min(game.timeout, Math.ceil((timeoutEnd - now) / 1000))
            : null,
          attacking: game.dead ? !game.attacking : game.attacking,
          message: game.messageTime > 0 ? game.message : "",
          name: game.roster[game.selected]!.lastName
        };
        const hash = JSON.stringify(next);
        if (hash !== prevHud) {
          setHud(next);
          prevHud = hash;
        }
        if (wasPlaying || state === "playing")
          view.render(elapsed, deviceName, trailing);
      }
      frame = requestAnimationFrame(loop);
    }
    window.addEventListener("keydown", key, true);
    window.addEventListener("keyup", key, true);
    window.addEventListener("blur", pause);
    surface.addEventListener("webglcontextlost", lost);
    const resize = new ResizeObserver(() =>
      view?.render(0, deviceName, trailing)
    );
    resize.observe(surface);
    frame = requestAnimationFrame(loop);
    void Promise.all([
      import("./view.js"),
      fetchRoster(programId),
      fetchRoster(opponentId)
    ])
      .then(async ([module, a, b]) => {
        const home = away ? b.program : a.program;
        const art = await module.loadCourtArt(home);
        if (cancelled) return;
        game = new Game([...lineup(a), ...lineup(b)], (effect) => {
          if (!mute) audio?.play(effect);
          if (!mute && effect === "net" && game?.attacking === !away)
            audio?.cheer();
          if (effect === "rim" || effect === "net") {
            const motor = currentPad()?.vibrationActuator;
            if (motor?.playEffect)
              void motor
                .playEffect("dual-rumble", {
                  duration: effect === "net" ? 120 : 65,
                  strongMagnitude: effect === "rim" ? 0.35 : 0.12,
                  weakMagnitude: 0.45
                })
                .catch(() => {});
          }
        });
        const programs = [a.program, b.program];
        setTeams(programs);
        view = module.createView(surface, game, programs, home, art);
        view.render(0, deviceName, trailing);
        change("ready");
      })
      .catch(fail);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("keyup", key, true);
      window.removeEventListener("blur", pause);
      surface.removeEventListener("webglcontextlost", lost);
      view?.dispose();
      audio?.dispose();
      modal.close();
    };
  }, [programId, opponentId, away]);
  const [move, sprint, pass, shot, bounce, lob, guard, stick, menu] =
    buttons(device);
  const playing = screen === "playing",
    ready = screen === "ready";
  const end = screen === "final",
    keyboard = device === "keyboard";
  const icons = keyboard ? "R" : device === "Xbox" ? "RB" : "R1";
  const intermission = screen === "break";
  const timeout = screen === "timeout";
  const half = intermission && hud.period === 1;
  const winner = teams[hud.a > hud.b ? 0 : 1];
  return (
    <dialog
      ref={dialog}
      aria-label="Five-on-five scrimmage"
      className="court-dialog"
      onCancel={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvas}
        aria-description={hud.name ? "You control " + hud.name : undefined}
        tabIndex={-1}
        aria-label={
          baseline
            ? "Full court. You wear white and attack up."
            : "Full court. Your team wears white and attacks to the right."
        }
      />
      {teams.length === 2 && (
        <div className="court-score">
          {teams.map((t, i) => (
            <div key={t.id} data-ball={playing && hud.attacking === (i === 0)}>
              <ProgramMark
                programId={t.id}
                displayName={t.displayName}
                decorative
              />
              <span title={t.displayName}>
                {divisionOneSchool(t.id, t.displayName)?.abbreviation ??
                  t.shortName}
              </span>
              <strong>{i === 0 ? hud.a : hud.b}</strong>
            </div>
          ))}
          <div className="court-clock">
            <small>
              {end
                ? hud.period > 2
                  ? "Final / " + periodText(hud.period)
                  : "Final"
                : half
                  ? "Half"
                  : periodText(hud.period)}
            </small>
            <strong aria-label="Game clock">
              {ready ? clockText(minutes * 60) : hud.gameClock}
            </strong>
            {!intermission && !end && (
              <b aria-label="Shot clock">{hud.clock}</b>
            )}
          </div>
        </div>
      )}
      {playing && (
        <>
          <button
            type="button"
            className="court-pause"
            title={"Pause · " + menu}
            aria-label="Pause"
            onClick={() => actions.current.toggle()}
          >
            Ⅱ
          </button>
          <div className="court-feedback" role="status">
            {hud.message}
          </div>
          <TouchCourt input={touch} attacking={hud.attacking} />
          <span className="court-announcer">
            {hud.attacking ? "Offense" : "Defense"} · {hud.name}
          </span>
        </>
      )}
      {!playing && (
        <div className="court-break">
          <section>
            <small>
              {teams[away ? 1 : 0]?.arenaName ?? "College basketball"}　 /　
              Scrimmage
            </small>
            <h2>
              {intermission
                ? half
                  ? "Halftime"
                  : "Overtime"
                : timeout
                  ? "Timeout"
                  : ready
                    ? "Take the floor"
                    : end
                      ? winner?.shortName + " wins"
                      : screen === "paused"
                        ? "Paused"
                        : screen === "error"
                          ? "Court unavailable"
                          : "Getting the teams ready…"}
            </h2>
            {ready && (
              <div
                role="group"
                aria-label="Half length"
                className="court-length"
              >
                <span>{!keyboard && "D-pad ← → · "}Half length</span>
                {([20, 10] as const).map((value) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={minutes === value}
                    onClick={() => actions.current.length(value)}
                  >
                    {value} min
                  </button>
                ))}
              </div>
            )}
            {intermission && (
              <p>
                {half ? "Switch ends" : "Tied game"} · {half ? minutes : 5}{" "}
                minutes
              </p>
            )}
            {timeout && (
              <p>
                {hud.timeout} seconds · {hud.timeouts} timeouts left
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {reason && <p role="status">{reason}</p>}
            {(ready || screen === "paused") && (
              <>
                <p>
                  You wear white and attack {baseline ? "up" : "right"}. Aim to
                  pick a receiver. Release in the green to shoot.
                </p>
                <p className="touch-hint">
                  Drag the left stick to move and aim. Hold Shoot, then lift
                  your thumb to release.
                </p>
                <div className="court-bindings">
                  <span>
                    <kbd>{move}</kbd> Move & aim
                  </span>
                  <span>
                    <kbd>{sprint}</kbd> Sprint
                  </span>
                  <span>
                    <kbd>{shot}</kbd> Shoot / steal
                  </span>
                  <span>
                    <kbd>{pass}</kbd> Pass / switch
                  </span>
                  <span>
                    <kbd>{lob}</kbd> Lob / block
                  </span>
                  <span>
                    <kbd>{bounce}</kbd> Bounce / charge
                  </span>
                  <span>
                    <kbd>{stick}</kbd> Crossover
                  </span>
                  <span>
                    <kbd>{guard}</kbd> Post up / guard
                  </span>
                  <span>
                    <kbd>
                      {keyboard ? "H" : device === "Xbox" ? "LB" : "L1"}
                    </kbd>{" "}
                    Pick / double
                  </span>
                  <span>
                    <kbd>{shot}</kbd> Tap to pump fake
                  </span>
                  <span>
                    <kbd>{icons}</kbd> Pass / switch icons
                  </span>
                  <span>
                    <kbd>{menu}</kbd> Pause
                  </span>
                  <span>
                    <kbd>
                      {keyboard ? "T" : device === "Xbox" ? "View" : "Share"}
                    </kbd>{" "}
                    Timeout ({hud.timeouts})
                  </span>
                  <span title="Last two minutes of the second half and overtime">
                    <kbd>{keyboard ? "V" : "D-pad ↓"}</kbd> Coach · final 2:00
                  </span>
                </div>
                {!keyboard && (
                  <p>
                    {device} · Pull the right stick down and release to shoot.
                  </p>
                )}
              </>
            )}
            {(ready || screen === "paused") && (
              <button
                type="button"
                className="court-camera"
                onClick={() => actions.current.camera()}
              >
                <kbd>{keyboard ? "C" : "D-pad ↑"}</kbd> Camera ·{" "}
                {baseline ? "Baseline" : "Broadcast"}
              </button>
            )}
            {(ready || end) && (
              <p>Exhibition only · Your record stays unchanged.</p>
            )}
            <div className="court-options">
              {(ready ||
                end ||
                intermission ||
                timeout ||
                screen === "paused") && (
                <button
                  type="button"
                  className="court-go"
                  onClick={() => actions.current.toggle()}
                >
                  {!keyboard && pass + "　"}
                  {ready
                    ? "Tip off"
                    : end
                      ? "Rematch"
                      : intermission
                        ? half
                          ? "Start second half"
                          : "Start " + periodText(hud.period + 1)
                        : "Resume"}
                </button>
              )}
              <button type="button" onClick={onExit}>
                {!keyboard && bounce + "　"}Back to matchup
              </button>
              {screen !== "loading" && !error && (
                <button
                  type="button"
                  aria-pressed={!muted}
                  onClick={() => actions.current.mute()}
                >
                  {!keyboard && (device === "Xbox" ? "View · " : "Share · ")}
                  Sound {muted ? "off" : "on"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </dialog>
  );
}
