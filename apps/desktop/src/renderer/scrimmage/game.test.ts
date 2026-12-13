import { clockText, shotText, periodText } from "./timing.js";
import { describe, it, expect } from "vitest";
import { venueFor } from "./venue.js";
import {
  Game,
  idle,
  release,
  shotValue,
  type Player,
  type Controls,
  arc,
  rimX,
  lineup
} from "./game.js";
import { courtControls, readControls } from "./input.js";
import type { ProgramRosterView } from "@cbb/contracts";

function setup(random = 0.99) {
  const players = Array.from(
    { length: 10 },
    (_, i) =>
      ({
        id: String(i),
        overall: 70,
        canCompete: true,
        heightInches: 72 + i
      }) as Player
  );
  return new Game(
    players,
    () => {},
    () => random
  );
}
function advance(game: Game, time: number, input: Partial<Controls> = {}) {
  const controls = { ...idle, ...input };
  for (let i = 0; i < Math.round(time * 120); i++) game.tick(1 / 120, controls);
}
describe("5 on 5 exhibition", () => {
  it("uses eligible rotation players ordered by height", () => {
    const players = setup().roster;
    players[9]!.canCompete = false;
    const roster = {
      program: { shortName: "Test" },
      players,
      assignments: players.map((p, i) => ({
        playerId: p.id,
        totalMinutes: i * 4
      }))
    } as ProgramRosterView;
    expect(lineup(roster).map((p) => p.id)).toEqual(["4", "5", "6", "7", "8"]);
    expect(() => lineup({ ...roster, players: players.slice(0, 4) })).toThrow(
      /five eligible/
    );
  });
  it("measures both arcs and corners", () => {
    for (const i of [0, 5]) {
      const x = (i === 0 ? 1 : -1) * rimX;
      expect(shotValue({ x, z: 21.7 }, i)).toBe(3);
      expect(shotValue({ x, z: 21.4 }, i)).toBe(2);
      expect(shotValue({ x: Math.sign(x) * (rimX - arc - 0.1), z: 0 }, i)).toBe(
        3
      );
    }
  });
  it("moves, passes in the chosen direction and hands over control once", () => {
    const g = setup();
    advance(g, 0.21, { x: 1, sprint: true });
    expect(g.owner.x).toBeGreaterThan(15);
    const aim = g.aim({ x: 0, z: -1 });
    expect(aim).toBe(1);
    advance(g, 1, { pass: true, z: -1 });
    expect(g.handler).toBe(aim);
    expect(g.selected).toBe(aim);
    expect(g.flight).toBeNull();
  });
  it("a timed shot scores once and sends the other five the opposite way", () => {
    const g = setup();
    g.owner.x = 18;
    g.players[5]!.z = 19;
    advance(g, release, { shoot: true });
    advance(g, 1.7);
    expect(g.scores).toEqual([3, 0]);
    advance(g, 1);
    expect(g.attacking).toBe(false);
    expect(g.selected).toBeLessThan(5);
    const old = g.selected;
    advance(g, 0.1, { pass: true, contest: true });
    expect(g.selected).not.toBe(old);
    expect(g.controlled.jump).toBeGreaterThan(0);
    advance(g, 12);
    expect(g.scores[0]).toBe(3);
  });
  it("plays past eleven, ends on time and resets on rematch", () => {
    const g = setup(0);
    g.scores[0] = 9;
    advance(g, 0.6, { shoot: true });
    advance(g, 5);
    expect(g.scores[0]).toBe(12);
    expect(g.winner).toBeNull();
    g.period = 2;
    g.remaining = 0.1;
    advance(g, 2);
    expect(g.winner).toBe(0);
    const time = g.time;
    advance(g, 2);
    expect(g.time).toBe(time);
    g.restart();
    expect(g.winner).toBeNull();
    expect(g.scores).toEqual([0, 0]);
    expect(g.dead).toBe(false);
    expect(g.clock).toBe(30);
  });
  it("returns the ball to a rebounder on a miss and turns over shot clock violations", () => {
    const g = setup();
    advance(g, 0.25, { shoot: true });
    advance(g, 2.8);
    expect(g.flight).toBeNull();
    expect(g.scores).toEqual([0, 0]);
    expect(g.message).toMatch(/Rebound|board/);
    const side = g.attacking;
    g.clock = 0.001;
    advance(g, 0.02);
    expect(g.attacking).toBe(!side);
  });
  it("keeps ten athletes finite and in bounds through repeated changes of possession", () => {
    const g = setup(0.6);
    for (let i = 0; i < 400; i++) {
      advance(g, 0.2, {
        x: 1,
        z: Math.cos(i),
        shoot: i % 19 < 3,
        pass: i % 23 === 20,
        sprint: true
      });
      for (const p of g.players) {
        expect(Math.abs(p.x)).toBeLessThan(47);
        expect(Math.abs(p.z)).toBeLessThan(25);
      }
    }
  });
});
describe("standard gamepad", () => {
  const pad = (axes: number[], ...pressed: number[]) =>
    readControls(new Set(), {
      axes,
      buttons: Array.from({ length: 10 }, (_, i) => ({
        pressed: pressed.includes(i),
        value: 0,
        touched: false
      }))
    });
  it("filters drift and normalizes full diagonal movement", () => {
    expect(pad([0.06, -0.05])).toEqual(idle);
    const stick = pad([1, 1]);
    expect(Math.hypot(stick.x, stick.z)).toBeCloseTo(1);
  });
  it("targets specific teammates with RB and suppresses a held tipoff button", () => {
    const g = setup();
    g.sync(pad([], 0));
    advance(g, 0.15, pad([], 0));
    expect(g.flight).toBeNull();
    const icons = pad([], 5, 1);
    expect(icons.receiver).toBe(1);
    advance(g, 0.02, icons);
    expect(g.flight?.kind).toBe("pass");
    expect(g.flight?.receiver).toBe(1);
    expect(pad([], 5, 6).receiver).toBe(4);
  });
  it("keeps RB icons up between taps, then sends the pass or switches on defense", () => {
    const g = setup();
    advance(g, 0.05, pad([], 5));
    advance(g, 0.1);
    expect(g.icons).toBe(true);
    advance(g, 0.03, pad([], 2));
    expect(g.flight?.receiver).toBe(2);
    expect(g.charge).toBe(0);
    g.clock = 0.001;
    advance(g, 0.02);
    expect(g.attacking).toBe(false);
    advance(g, 0.04, pad([], 5));
    advance(g, 0.04);
    advance(g, 0.04, pad([], 3));
    expect(g.selected).toBe(3);
    expect(g.controlled.jump).toBe(0);
  });
  it("distinguishes X pump fakes, LT post-ups and LB screens", () => {
    const g = setup();
    advance(g, 0.095, pad([], 2));
    advance(g, 0.03);
    expect(g.faking).toBe(true);
    expect(g.flight).toBeNull();
    advance(g, 0.4, pad([], 6));
    expect(g.posting).toBe(true);
    advance(g, 0.3, pad([], 4));
    expect(g.screener).toBe(4);
    advance(g, 2);
    expect(g.screener).toBe(-1);
  });
  it("keeps a stick contest grounded, blocks with Y and braces with B", () => {
    const g = setup();
    g.clock = 0.001;
    advance(g, 0.03);
    advance(g, 0.07, pad([0, 0, 0, -1]));
    expect(g.handsUp).toBe(true);
    expect(g.controlled.jump).toBe(0);
    advance(g, 0.3, pad([], 1));
    expect(g.planted).toBe(true);
    advance(g, 0.05, pad([], 3));
    expect(g.controlled.jump).toBeGreaterThan(0);
  });
  it("uses RB with the right stick for a pass and releases a stick shot on the upward push", () => {
    const g = setup();
    advance(g, 0.02, pad([0, 0, 0, -1], 5));
    expect(g.flight?.receiver).toBe(1);
    const shot = setup();
    advance(shot, release, pad([0, 0, 0, 1]));
    advance(shot, 0.02, pad([0, 0, 0, -1]));
    expect(shot.flight?.kind).toBe("shot");
  });
  it("maps face buttons, both triggers, menu and the right stick", () => {
    expect(pad([], 0, 1, 2, 3, 6, 7, 9)).toMatchObject({
      pass: true,
      bounce: true,
      shoot: true,
      lob: true,
      contest: true,
      sprint: true,
      guard: true,
      pause: true
    });
    expect(pad([0, 0, -0.8, 0]).cross).toBe(-1);
    expect(pad([0, 0, 0, 0.85]).shoot).toBe(true);
    expect(pad([0, 0, 0, -0.9]).stickUp).toBe(true);
  });
});

it("keeps movement and passing relative to either attacking basket in baseline view", () => {
  const up = readControls(new Set(["KeyW"]));
  expect(courtControls(up, false, true)).toEqual(up);
  expect(courtControls(up, true, true).x).toBe(1);
  expect(courtControls(up, true, false).x).toBe(-1);
  const right = readControls(new Set(["KeyD"]));
  expect(courtControls(right, true, true).z).toBe(1);
  expect(courtControls(right, true, false).z).toBe(-1);
});

it("uses a stable school identity and distinguishes compact, raked and upper-deck arenas", () => {
  const home = { id: "pine", arenaId: "gym", arenaCapacity: 5800 };
  expect(venueFor(home)).toEqual(venueFor({ ...home }));
  expect(venueFor(home).type).toBe("gym");
  expect(venueFor({ ...home, arenaCapacity: 9500 }).type).toBe("fieldhouse");
  expect(venueFor({ ...home, arenaCapacity: 15000 }).balcony).toBe(true);
  expect(venueFor({ ...home, id: "willow" }).seed).not.toBe(
    venueFor(home).seed
  );
});
it("moves the dribble across the body over multiple frames and shows the intended receiver", () => {
  const g = setup();
  advance(g, 0.1, { cross: -1, z: -1 });
  expect(g.owner.dribbleSide).toBeGreaterThan(-1);
  expect(g.owner.dribbleSide).toBeLessThan(1);
  expect(g.passTarget).toBe(g.aim({ x: 0, z: -1 }));
  advance(g, 0.32);
  expect(g.owner.dribbleSide).toBe(1);
  expect(g.passTarget).toBe(-1);
});
it("keeps a pass in the throwing motion before the ball leaves the hand", () => {
  const g = setup();
  advance(g, 0.07, { pass: true, z: 1 });
  expect(g.flight!.elapsed).toBeLessThan(0);
  advance(g, 0.14);
  expect(g.flight!.elapsed).toBeGreaterThan(0);
  advance(g, 0.7);
  expect(g.handler).toBe(2);
});

describe("college timing", () => {
  it("uses regulation halves by default and preserves scores through the break", () => {
    const g = setup(0);
    g.restart();
    expect(g.remaining).toBe(1200);
    g.scores = [37, 35];
    g.remaining = 0.01;
    advance(g, 1);
    expect(g.intermission).toBe(true);
    expect(g.winner).toBeNull();
    expect(g.remaining).toBe(0);
    expect(g.shotClock).toBeNull();
    g.nextPeriod();
    expect(g.attacking).toBe(false);
    expect(g.scores).toEqual([37, 35]);
    expect(g.period).toBe(2);
    expect(g.remaining).toBe(1200);
    expect(g.clock).toBe(30);
  });
  it("runs both shortened halves at real speed, then as many five-minute overtimes as needed", () => {
    const g = setup();
    g.restart(10);
    for (const period of [1, 2]) {
      expect(g.period).toBe(period);
      expect(g.remaining).toBe(600);
      advance(g, 540);
      expect(g.remaining).toBeCloseTo(60);
      // Account for late made-basket stoppages in the second half.
      let stopped = 0;
      for (
        let frame = 0;
        frame < 59 * 120 + stopped && stopped < 30 * 120;
        frame++
      ) {
        const before = g.remaining;
        g.tick(1 / 120, idle);
        if (before === g.remaining) stopped++;
      }
      expect(g.remaining).toBeCloseTo(1);
      // Give the teams an even score at the end of regulation.
      g.scores = [44, 44];
      advance(g, 3);
      expect(g.intermission).toBe(true);
      g.nextPeriod();
    }
    for (const period of [3, 4]) {
      expect(g.remaining).toBe(300);
      expect(g.period).toBe(period);
      expect(g.fullTimeouts).toBe(4 + period - 2);
      g.remaining = 0.1;
      if (period === 4) g.scores[1] += 2;
      advance(g, 2);
      g.nextPeriod();
    }
    expect(g.winner).toBe(1);
    g.restart();
    expect(g.remaining).toBe(600);
    expect(g.period).toBe(1);
    expect(g.fullTimeouts).toBe(4);
  }, 15000);
  it.each([
    [1, 45, false],
    [2, 90, false],
    [2, 60, false],
    [2, 59.9, true],
    [3, 32, true]
  ] as const)(
    "applies the made-basket stop in period %i with %f seconds left",
    (period, time, stop) => {
      const g = setup(0);
      g.period = period;
      advance(g, 0.6, { shoot: true });
      advance(g, 0.4);
      const f = g.flight!;
      const flight = f.duration - f.elapsed;
      g.remaining = time + flight;
      g.tick(flight, idle);
      expect(g.dead).toBe(true);
      advance(g, 0.5);
      expect(g.remaining).toBeCloseTo(stop ? time : time - 0.5);
      advance(g, 0.8);
      expect(g.remaining).toBeLessThan(time);
    }
  );
  it.each(["remaining", "clock"] as const)(
    "requires release, not a gather, at the %s horn",
    (key) => {
      for (const deadline of [0.168, 0.17, 0.172, 0.21]) {
        const released = deadline > 0.17;
        const g = setup(0);
        g.period = 2;
        g.scores = [45, 47];
        advance(g, 0.6, { shoot: true });
        g[key] = deadline;
        advance(g, 0.3);
        expect(g.scores).toEqual([45, 47]);
        if (released) expect(g.winner).toBeNull();
        advance(g, 2);
        expect(g.scores[0]).toBe(released ? 48 : 45);
        if (key === "remaining") expect(g.winner).toBe(released ? 0 : 1);
        else if (released) expect(g.dead).toBe(true);
        else expect(g.attacking).toBe(false);
      }
    }
  );
  it("gives a rim rebound 20 on offense, 30 on defense and blanks a longer clock", () => {
    for (const offensive of [true, false]) {
      const g = setup();
      advance(g, 0.32, { shoot: true });
      advance(g, 1.7);
      const f = g.flight!;
      expect(f.kind).toBe("rebound");
      g.remaining = 25;
      advance(g, f.duration - f.elapsed - 0.02);
      for (const p of g.players) p.x = -10;
      Object.assign(g.players[offensive ? 1 : 6]!, f.to);
      g.tick(f.duration - f.elapsed + 0.001, idle);
      expect(g.clock).toBe(offensive ? 20 : 30);
      expect(g.shotClock).toBe(offensive ? 20 : null);
    }
  });
  it("separates player and coach requests and freezes both clocks during timeouts", () => {
    const g = setup(0);
    g.remaining = 60;
    g.requestTimeout(true);
    expect(g.timeout).toBeNull();
    g.requestTimeout();
    expect(g.timeout).toBe(30);
    advance(g, 5);
    expect(g.remaining).toBe(60);
    expect(g.clock).toBe(30);
    g.timeout = null;
    g.period = 2;
    g.remaining = 120.1;
    g.requestTimeout(true);
    expect(g.timeout).toBeNull();
    g.remaining = 120;
    for (const expected of [30, 75, 75, 75, 75, null]) {
      g.requestTimeout(true);
      expect(g.timeout).toBe(expected);
      g.timeout = null;
    }
  });
  it("turns the ball over after ten seconds and for a return across half court", () => {
    const g = setup(0);
    g.restart();
    advance(g, 9.9);
    expect(g.attacking).toBe(true);
    advance(g, 0.2);
    expect(g.message).toBe("10-second violation");
    expect(g.owner.x).toBeLessThan(0);
    expect(shotText(g.clock)).toBe("20");
    expect(g.attacking).toBe(false);
    g.restart();
    advance(g, 0.7, { x: 1 });
    advance(g, 0.9, { x: -1 });
    expect(g.message).toBe("Backcourt violation");
    expect(g.owner.x).toBeLessThan(0);
    expect(shotText(g.clock)).toBe("20");
  });
  it("prevents a controlled shot after a tap-only inbound, but allows one at 0.4", () => {
    for (const time of [0.25, 0.3, 0.4]) {
      const g = setup(0);
      g.period = 2;
      g.scores = [57, 58];
      advance(g, 0.6, { shoot: true });
      advance(g, 0.4);
      const flight = g.flight!;
      g.remaining = flight.duration - flight.elapsed + time;
      advance(g, 6);
      expect(g.scores).toEqual([60, time <= 0.3 ? 58 : 61]);
      expect(g.winner).toBe(time <= 0.3 ? 0 : 1);
    }
  });
  it("protects a lead with the shot clock off but takes a last shot when trailing", () => {
    for (const leading of [false, true]) {
      const g = setup();
      g.restart();
      g.period = 2;
      g.scores = leading ? [59, 60] : [60, 59];
      g.remaining = 0.44;
      advance(g, 0.24);
      expect(g.flight?.kind).toBe(leading ? undefined : "shot");
    }
  });
  it("displays tenths at the end of a period and shot clock", () => {
    expect([1200, 60, 59.9, 0.1, 0].map(clockText)).toEqual([
      "20:00",
      "1:00",
      "59.9",
      "0.1",
      "0.0"
    ]);
    expect([30, 5, 4.8, 0, null].map(shotText)).toEqual([
      "30",
      "5",
      "4.8",
      "0.0",
      ""
    ]);
    expect([1, 2, 3, 4].map(periodText)).toEqual(["1st", "2nd", "OT", "2OT"]);
  });
});
