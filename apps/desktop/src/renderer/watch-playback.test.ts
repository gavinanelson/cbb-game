import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduleWatchTick } from "./watch-playback.js";

function setup() {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { hidden: false });
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", page);
  return { window, page, pause: vi.fn(), reveal: vi.fn() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Watch clock", () => {
  it("reveals once per snapshot and waits for the native result", () => {
    const { pause, reveal } = setup();
    const cancel = scheduleWatchTick(1, false, reveal, pause);
    vi.advanceTimersByTime(1599);
    expect(reveal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30000);
    expect(reveal).toHaveBeenCalledTimes(1);
    cancel();
    const finish = scheduleWatchTick(8, true, reveal, pause);
    vi.advanceTimersByTime(30000);
    expect(reveal).toHaveBeenCalledTimes(1);
    finish();
  });
  it("replaces pending timers on a speed change and clears a paused tick", () => {
    const { pause, reveal } = setup();
    const cancel = scheduleWatchTick(1, false, reveal, pause);
    vi.advanceTimersByTime(100);
    cancel();
    const stop = scheduleWatchTick(8, false, reveal, pause);
    vi.advanceTimersByTime(199);
    expect(reveal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reveal).toHaveBeenCalledOnce();
    stop();
    scheduleWatchTick(4, false, reveal, pause)();
    vi.advanceTimersByTime(30000);
    expect(reveal).toHaveBeenCalledOnce();
  });
  it("pauses in the background even during a request and removes both listeners on exit", () => {
    const { page, window, pause, reveal } = setup();
    const clear = scheduleWatchTick(2, true, reveal, pause);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(pause).not.toHaveBeenCalled();
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(pause).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("pagehide"));
    expect(pause).toHaveBeenCalledTimes(2);
    clear();
    page.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
    expect(pause).toHaveBeenCalledTimes(2);
  });
});
