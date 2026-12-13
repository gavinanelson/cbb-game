import { countdown, type HalfMinutes } from "./timing.js";
import type { ProgramRosterView } from "@cbb/contracts";

export type Player = ProgramRosterView["players"][number];
export function lineup(roster: ProgramRosterView) {
  const minutes = new Map(
    roster.assignments.map((a) => [a.playerId, a.totalMinutes])
  );
  const five = roster.players
    .filter((p) => p.canCompete)
    .sort(
      (a, b) =>
        (minutes.get(b.id) ?? 0) - (minutes.get(a.id) ?? 0) ||
        b.overall - a.overall
    )
    .slice(0, 5);
  if (five.length < 5)
    throw new Error(
      roster.program.shortName + " needs five eligible players for a scrimmage."
    );
  const order = [
    "pointGuard",
    "shootingGuard",
    "smallForward",
    "powerForward",
    "center"
  ];
  return five.sort(
    (a, b) =>
      order.indexOf(a.primaryPosition) - order.indexOf(b.primaryPosition) ||
      a.heightInches - b.heightInches
  );
}
export interface Point {
  x: number;
  z: number;
}
export interface Position extends Point {
  y: number;
}
export interface Controls extends Point {
  baseline: boolean;
  screen: boolean;
  stickUp: boolean;
  stickDown: boolean;
  sprint: boolean;
  guard: boolean;
  shoot: boolean;
  pass: boolean;
  lob: boolean;
  bounce: boolean;
  cross: number;
  contest: boolean;
  pause: boolean;
  icons: boolean;
  receiver: number;
}
export const idle: Controls = {
  x: 0,
  z: 0,
  baseline: false,
  screen: false,
  stickUp: false,
  stickDown: false,
  sprint: false,
  guard: false,
  shoot: false,
  pass: false,
  lob: false,
  bounce: false,
  cross: 0,
  contest: false,
  pause: false,
  icons: false,
  receiver: -1
};
export const rimX = 41.75;
export const arc = 22 + 1.75 / 12;
export const release = 0.64;
export const windowSize = 0.085;
export const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.z - a.z);
const team = (i: number) => (i < 5 ? 0 : 1);
const direction = (i: number) => (i < 5 ? 1 : -1);
const hoop = (i: number) => ({ x: direction(i) * rimX, z: 0 });
export const shotValue = (p: Point, i: number) =>
  dist(p, hoop(i)) > arc || Math.abs(p.z) > 21.65 ? 3 : 2;
export type Sound =
  "horn" | "bounce" | "rim" | "net" | "whistle" | "step" | "catch";
interface Flight {
  kind: "pass" | "bounce" | "lob" | "shot" | "rebound";
  from: Position;
  to: Position;
  elapsed: number;
  duration: number;
  receiver: number;
  points: number;
  made: boolean;
  dunk: boolean;
}
export class Game {
  players = Array.from({ length: 10 }, (_, i) => ({
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: (direction(i) * Math.PI) / 2,
    stride: 0,
    jump: 0,
    follow: 0,
    reach: 0,
    dribbleSide: -1,
    hand: -1
  }));
  ball: Position = { x: 0, y: 3, z: 0 };
  scores: [number, number] = [0, 0];
  handler = 0;
  selected = 0;
  clock = 30;
  halfMinutes: HalfMinutes = 20;
  remaining = 1200;
  period = 1;
  intermission = false;
  timeout: 30 | 75 | null = null;
  shortTimeouts = 2;
  fullTimeouts = 4;
  private openingSide = 0;
  private stoppedAfterGoal = false;
  private frontcourt = true;
  private backcourt = 10;
  private rimContact = false;
  private tapOnly = false;
  get shotClock() {
    if (
      this.dead ||
      this.intermission ||
      this.winner !== null ||
      this.rimContact ||
      this.clock > this.remaining + 1e-7
    )
      return null;
    return this.clock;
  }
  get coachWindow() {
    return (
      this.period >= 2 && this.remaining <= 120 + 1e-7 && this.remaining > 0
    );
  }
  // Non-media timeout allotment (5-14.8). A player with control can ask
  // throughout the game. The coach has a separate live-ball request window.
  requestTimeout(coach = false) {
    if (
      this.intermission ||
      this.timeout ||
      !this.remaining ||
      this.winner !== null
    )
      return;
    if (!this.shortTimeouts && !this.fullTimeouts)
      return this.announce("No timeouts left");
    if (!this.dead && (!this.attacking || this.flight))
      return this.announce("Need control of the ball");
    if (!this.dead && coach && !this.coachWindow)
      return this.announce("Coach timeout · final 2:00 of 2nd half or OT");
    if (this.shortTimeouts) {
      this.shortTimeouts--;
      this.timeout = 30;
    } else {
      this.fullTimeouts--;
      this.timeout = 75;
    }
    this.backcourt = 10;
    this.tapOnly = Math.min(this.remaining, this.clock) <= 0.3 + 1e-7;
    this.charge = 0;
    this.icons = false;
    this.stoppedAfterGoal = this.dead;
    this.sound("whistle");
  }
  time = 0;
  charge = 0;
  flight: Flight | null = null;
  message = "";
  messageTime = 0;
  winner: number | null = null;
  private last = idle;
  private resetTime = 0;
  private cutTime = 0;
  private dash = 0;
  private crossFrom = 0;
  private crossAge = 1;
  private behind = false;
  private catchTime = 0;
  passTarget = -1;
  private nextMove = 0;
  private attacks = 0;
  private shotArmed = true;
  private recovery = 0;
  private fakeTime = 0;
  private helper = -1;
  private rollTime = 0;
  private braced = 0;
  private stepBack = 0;
  get faking() {
    return this.fakeTime > 0;
  }
  get handsUp() {
    return !this.attacking && this.last.stickUp;
  }
  get posting() {
    return (
      this.attacking &&
      this.last.guard &&
      !this.flight &&
      !this.charge &&
      !this.icons
    );
  }
  get planted() {
    return this.braced > 0.22;
  }
  get screener() {
    return this.helper;
  }
  icons = false;
  private rebounders = new Set<number>();
  private get recovering() {
    return (
      !this.attacking &&
      dist(this.controlled, this.owner) > 24 &&
      this.recovery > 0.65
    );
  }
  // Ignore held menu buttons when returning to live action.
  sync(input: Controls) {
    this.last = input;
    this.shotArmed = !input.shoot;
    if (!input.shoot) this.charge = 0;
  }
  private bouncePhase = 0;
  constructor(
    readonly roster: Player[],
    private sound: (s: Sound) => void = () => {},
    private random = Math.random
  ) {
    this.checkBall(0, true);
  }
  restart(minutes = this.halfMinutes) {
    this.halfMinutes = minutes;
    this.period = 1;
    this.shortTimeouts = 2;
    this.fullTimeouts = 4;
    this.timeout = null;
    this.openingSide = this.random() < 0.5 ? 0 : 1;
    this.winner = null;
    this.scores = [0, 0];
    this.time = 0;
    this.resetTime = this.cutTime = this.messageTime = this.bouncePhase = 0;
    this.last = idle;
    this.startPeriod(this.openingSide);
  }
  private startPeriod(side: number) {
    this.intermission = false;
    this.remaining = this.period > 2 ? 300 : this.halfMinutes * 60;
    this.resetTime = this.cutTime = this.messageTime = 0;
    this.checkBall(side, true);
    // Resolve the tip or the second-half possession arrow at midcourt.
    this.owner.x = -3 * direction(this.handler);
    this.frontcourt = false;
    this.dribble(0);
    this.announce(
      (this.attacking ? "Your ball" : "On defense") +
        "  ·  " +
        (this.period === 2 ? "Possession arrow" : "Opening tip")
    );
  }
  nextPeriod() {
    if (!this.intermission) return;
    this.period++;
    if (this.period > 2) this.fullTimeouts++;
    this.startPeriod(
      this.period === 2 ? 1 - this.openingSide : this.random() < 0.5 ? 0 : 1
    );
  }
  private finishPeriod() {
    this.flight = null;
    this.icons = false;
    this.charge = 0;
    this.passTarget = -1;
    const [a, b] = this.scores;
    if (this.period === 1 || a === b) this.intermission = true;
    else this.winner = a > b ? 0 : 1;
  }
  private startPossession(i: number, seconds = 30) {
    this.rimContact = this.stoppedAfterGoal = false;
    this.tapOnly = false;
    this.clock = seconds;
    this.attacks = 0;
    this.take(i);
    this.frontcourt = this.owner.x * direction(i) > 0;
    this.backcourt = 10;
  }
  get attacking() {
    return this.handler < 5;
  }
  get controlled() {
    return this.players[this.selected]!;
  }
  get owner() {
    return this.players[this.handler]!;
  }
  get dead() {
    return this.resetTime > 0;
  }
  private announce(message: string, seconds = 1.3) {
    this.message = message;
    this.messageTime = seconds;
  }
  private take(i: number) {
    this.handler = i;
    this.owner.dribbleSide = this.owner.hand;
    this.crossAge = 1;
    this.catchTime = 0.15;
    this.passTarget = -1;
    this.recovery = 0;
    this.icons = false;
    this.helper = -1;
    this.rollTime = this.braced = this.fakeTime = this.stepBack = 0;
    this.flight = null;
    this.charge = 0;
    this.dash = 0;
    this.selected = i < 5 ? i : this.closest(this.owner, 0);
    this.nextMove =
      this.time +
      (!this.attacking && this.settingUp ? 2.7 : 1.15) +
      this.random() * 0.9;
    this.shotArmed = !this.last.shoot;
  }
  private checkBall(side: number, frontcourt = false) {
    const dir = side === 0 ? 1 : -1;
    for (const [i, p] of this.players.entries()) {
      const def = team(i) !== side;
      const lane = i % 5;
      const start = frontcourt
        ? [13, 24, 24, 38, 36]
        : [-41, -31, -30, -19, -15];
      p.x =
        dir *
        (def
          ? (frontcourt ? [19, 26, 26, 38, 38] : [-30, -17, -15, 1, 4])[lane]!
          : start[lane]!);
      p.z = [0, -17, 17, -8, 8][lane]! * (def ? 0.77 : 1);
      p.vx = p.vz = p.jump = p.follow = p.reach = 0;
      p.yaw = (direction(i) * Math.PI) / 2;
    }
    this.startPossession(side * 5);
    this.tapOnly = this.remaining <= 0.3 + 1e-7;
    this.catchTime = 0;
    this.dribble(0);
  }
  private closest(point: Point, side: number, skip = -1) {
    let best = -1,
      range = Infinity;
    for (let i = side * 5; i < side * 5 + 5; i++) {
      const d = dist(point, this.players[i]!);
      if (i !== skip && d < range) {
        best = i;
        range = d;
      }
    }
    return best;
  }
  private change(i: number, label: string, seconds = 30) {
    this.startPossession(i, seconds);
    this.announce(label);
    this.sound("catch");
  }
  private passTo(i: number, kind: "pass" | "bounce" | "lob") {
    const d = dist(this.owner, this.players[i]!);
    this.icons = false;
    this.owner.reach = 0.28;
    this.flight = {
      kind,
      from: { ...this.ball },
      to: { x: 0, y: 4, z: 0 },
      elapsed: -0.145,
      duration: clamp(d / (kind === "lob" ? 39 : 60), 0.18, 1.05),
      receiver: i,
      points: 0,
      made: false,
      dunk: false
    };
  }
  aim(input: Point) {
    let best = -1,
      score = -Infinity;
    const length = Math.hypot(input.x, input.z);
    for (let i = 0; i < 5; i++) {
      if (i === this.handler) continue;
      const p = this.players[i]!,
        d = dist(p, this.owner) || 1;
      const dot =
        ((p.x - this.owner.x) * input.x + (p.z - this.owner.z) * input.z) /
        (length * d);
      const value =
        length > 0.2
          ? dot - d * 0.005
          : Math.min(dist(p, this.players[this.closest(p, 1)]!), 10) +
            p.x * 0.17 -
            d * 0.16;
      if (value > score) {
        best = i;
        score = value;
      }
    }
    return best;
  }
  private shoot(turbo: boolean) {
    // Rule 5-1.19. The automatic inbound is caught, never tapped.
    if (this.tapOnly) {
      this.charge = 0;
      this.announce("Tap only");
      return;
    }
    const shooter = this.owner,
      basket = hoop(this.handler);
    const range = dist(shooter, basket);
    const defender =
      this.players[this.closest(shooter, this.attacking ? 1 : 0)]!;
    const gap = dist(defender, shooter);
    const pressure =
      clamp((6 - gap) / 4, 0, 1) *
      (defender.jump > 0
        ? 0.68
        : this.handsUp && defender === this.controlled
          ? 0.55
          : 0.32);
    const error = Math.abs(this.charge - release);
    const dunk = turbo && range < 5 && gap > 2 && pressure < 0.48;
    const perfect = error <= windowSize;
    const rating = this.roster[this.handler]!.overall;
    const skill = (rating - 70) * 0.003;
    const accuracy =
      (range < 7 ? 0.9 : range < 17 ? 0.72 : 0.56) +
      skill -
      pressure -
      Math.max(0, range - 23) * 0.055;
    const made =
      dunk ||
      (this.attacking && perfect && range < 27 && pressure < 0.48) ||
      this.random() <
        clamp(accuracy - (this.attacking ? error * 1.55 : 0.1), 0.02, 0.96);
    const feedback = dunk
      ? "Dunk"
      : perfect
        ? "Excellent"
        : this.charge < release
          ? "Early"
          : "Late";
    if (this.attacking)
      this.announce(
        feedback +
          "  ·  " +
          (pressure > 0.32
            ? "Smothered"
            : pressure > 0.1
              ? "Contested"
              : "Open")
      );
    else this.announce(pressure > 0.25 ? "Good contest" : "Shot up", 0.85);
    shooter.jump = 0.66;
    shooter.follow = 0.8;
    const heading = Math.atan2(basket.x - shooter.x, -shooter.z);
    shooter.yaw = heading;
    const duration = dunk ? 0.32 : clamp(0.44 + range * 0.031, 0.55, 1.75);
    this.flight = {
      kind: "shot",
      from: {
        x: shooter.x + Math.sin(heading) * 1.05,
        z: shooter.z + Math.cos(heading) * 1.05,
        y: (7.65 * this.roster[this.handler]!.heightInches) / 78
      },
      to: { ...basket, y: 10 },
      elapsed: -0.17,
      duration,
      receiver: -1,
      points: shotValue(shooter, this.handler),
      made,
      dunk
    };
    this.charge = 0;
    this.shotArmed = false;
  }
  private advanceBall(dt: number) {
    const f = this.flight!;
    f.elapsed += dt;
    if (f.elapsed < 0) {
      if (f.receiver >= 0) {
        const p = this.owner,
          to = this.players[f.receiver]!;
        const a = Math.atan2(to.x - p.x, to.z - p.z);
        const extension = 1.03 + 1.13 * clamp(1 + f.elapsed / 0.145, 0, 1);
        f.from = {
          x: p.x + Math.sin(a) * extension,
          z: p.z + Math.cos(a) * extension,
          y: f.kind === "lob" ? 5.73 : 4.36
        };
      }
      const weight = dt / (dt - f.elapsed);
      this.ball.x += (f.from.x - this.ball.x) * weight;
      this.ball.z += (f.from.z - this.ball.z) * weight;
      this.ball.y += (f.from.y - this.ball.y) * weight;
      return;
    }
    const t = Math.min(1, f.elapsed / f.duration);
    const passing = f.receiver >= 0;
    if (passing) {
      const p = this.players[f.receiver]!;
      f.to = {
        x: p.x + Math.sin(p.yaw) * 1.55,
        y: 4.15,
        z: p.z + Math.cos(p.yaw) * 1.55
      };
    }
    const height =
      f.kind === "shot"
        ? f.dunk
          ? 0.65
          : 4.02 * f.duration ** 2
        : f.kind === "lob"
          ? 5
          : f.kind === "bounce"
            ? -3.85
            : f.kind === "rebound"
              ? 2.1
              : 1;
    this.ball = {
      x: f.from.x + (f.to.x - f.from.x) * t,
      z: f.from.z + (f.to.z - f.from.z) * t,
      y: f.from.y + (f.to.y - f.from.y) * t + 4 * height * t * (1 - t)
    };
    if (f.kind === "shot" && t < 0.24 && !f.dunk && this.ball.y < 9.6) {
      const defender =
        this.players[this.closest(this.ball, this.attacking ? 1 : 0)]!;
      if (
        defender.jump > 0.1 &&
        defender.jump < 0.59 &&
        dist(defender, this.ball) < 1.5
      ) {
        this.announce("Blocked!");
        this.sound("catch");
        this.looseBall({
          x: clamp(defender.x - direction(this.handler) * 5, -45, 45),
          z: defender.z,
          y: 4
        });
        return;
      }
    }
    if (passing && t > 0.12 && t < 0.92 && this.ball.y < 6) {
      const i = this.closest(this.ball, this.attacking ? 1 : 0);
      if (
        dist(this.ball, this.players[i]!) <
        (this.players[i]!.reach > 0 ? 2.5 : 1.04)
      ) {
        this.change(i, "Intercepted");
        return;
      }
    }
    if (t < 1) return;
    if (passing) {
      this.take(f.receiver);
      this.sound("catch");
      return;
    }
    if (f.kind === "rebound") {
      const a = this.closest(f.to, 0),
        b = this.closest(f.to, 1);
      const rebounder =
        dist(f.to, this.players[a]!) - (this.players[a]!.jump > 0 ? 3 : 0) <
        dist(f.to, this.players[b]!)
          ? a
          : b;
      const offensive = team(rebounder) === team(this.handler);
      if (offensive && !this.rimContact) {
        this.take(rebounder);
        this.announce("Recovered");
      } else
        this.change(
          rebounder,
          offensive ? "Offensive board" : "Rebound",
          offensive ? 20 : 30
        );
      return;
    }
    if (f.made) {
      const side = team(this.handler);
      this.scores[side] += f.points;
      this.sound("net");
      this.flight = null;
      this.ball.y = 9.65;
      this.announce((f.dunk ? "Slam" : "Basket") + "  +" + f.points, 0.98);
      this.resetTime = 1;
      // Latch at the make. Crossing 59.9 during an inbound cannot stop time.
      this.stoppedAfterGoal = this.period >= 2 && this.remaining <= 59.9 + 1e-7;
    } else {
      this.rimContact = true;
      this.sound("rim");
      this.looseBall({
        x: f.to.x - direction(this.handler) * (2 + this.random() * 7),
        y: 5,
        z: this.random() * 14 - 7
      });
    }
  }
  private looseBall(to: Position) {
    this.flight = {
      ...this.flight!,
      kind: "rebound",
      from: this.ball,
      elapsed: 0,
      duration: 0.78,
      to
    };
    this.rebounders.clear();
    for (const side of [0, 1]) {
      const nearest = this.closest(to, side);
      this.rebounders.add(nearest);
      this.rebounders.add(this.closest(to, side, nearest));
    }
  }
  private dribble(dt: number) {
    const p = this.owner,
      old = this.bouncePhase;
    this.catchTime = Math.max(0, this.catchTime - dt);
    this.crossAge += dt;
    const cross = clamp(this.crossAge / 0.33, 0, 1),
      sweep = cross * cross * (3 - 2 * cross);
    p.dribbleSide = this.crossFrom * (1 - sweep) + p.hand * sweep;
    const gather = clamp(this.charge / 0.28, 0, 1);
    const held = Math.max(gather, this.faking ? 1 : 0, this.catchTime / 0.15);
    this.bouncePhase =
      cross < 1
        ? cross
        : (old + dt * (1.66 + Math.hypot(p.vx, p.vz) * 0.035)) % 1;
    if (old < 0.5 && this.bouncePhase >= 0.5 && held < 0.2)
      this.sound("bounce");
    const side = p.dribbleSide * 1.29 * (1 - held) + held * 0.12;
    const front = 1.23 - (this.behind ? 2.55 : 0) * Math.sin(cross * Math.PI);
    const carry = this.faking
      ? 4.1 + 1.55 * Math.sin((this.fakeTime * Math.PI) / 0.32)
      : 4.12 + Math.min(1, this.charge / release) * 2.14;
    const bounce =
      0.42 + 2.89 * (1 - (1 - Math.abs(this.bouncePhase * 2 - 1)) ** 2);
    this.ball = {
      x: p.x + Math.sin(p.yaw) * front + Math.cos(p.yaw) * side,
      z: p.z + Math.cos(p.yaw) * front - Math.sin(p.yaw) * side,
      y: bounce * (1 - held) + carry * held
    };
  }
  // Let the offense work the perimeter before turning the corner. Late
  // possessions and offensive rebounds need a quicker decision.
  private get settingUp() {
    if (this.coachWindow && this.scores[1] !== this.scores[0])
      return this.scores[1] > this.scores[0] && this.clock > 7;
    return Math.min(this.clock, this.remaining) > 13;
  }
  private cpu() {
    const p = this.owner,
      d = dist(p, hoop(this.handler));
    // Protect a late lead when the shot clock is off. Otherwise spend
    // most of the possession before seeking a shot.
    if (this.coachWindow && this.scores[1] > this.scores[0]) {
      if (this.shotClock === null || this.clock > 7) return;
    }
    const deadline = Math.min(this.clock, this.remaining);
    if (this.time < this.nextMove && deadline > 0.45) return;
    const gap = dist(p, this.players[this.closest(p, 0)]!);
    if (
      (d < 6 && gap > 3) ||
      deadline < 1 ||
      (!this.settingUp &&
        d < 24 &&
        (this.attacks >= 2 || gap > 5 || this.random() < 0.29))
    ) {
      this.shoot(d < 4);
      return;
    }
    if (d < 35) {
      let value = -Infinity,
        best = -1;
      for (let i = 5; i < 10; i++) {
        if (i === this.handler) continue;
        const q = this.players[i]!;
        const score =
          dist(q, this.players[this.closest(q, 0)]!) -
          dist(q, hoop(i)) * 0.17 +
          this.random() * 4;
        if (score > value) {
          value = score;
          best = i;
        }
      }
      this.attacks++;
      this.passTo(best, "pass");
    }
    this.nextMove = this.time + 1;
  }
  private move(dt: number, input: Controls) {
    const side = team(this.handler),
      dir = direction(this.handler);
    const ballX = this.owner.x * dir;
    for (const [i, p] of this.players.entries()) {
      p.jump = Math.max(0, p.jump - dt);
      p.follow = Math.max(0, p.follow - dt);
      p.reach = Math.max(0, p.reach - dt);
      let vx = 0,
        vz = 0;
      const offense = team(i) === side;
      const lane = i % 5;
      if (i === this.selected && !this.recovering) {
        let speed = this.planted
          ? 0
          : this.charge
            ? 2
            : this.posting
              ? 7
              : input.guard
                ? input.sprint
                  ? 16
                  : 10
                : input.sprint
                  ? 23
                  : 15;
        if (this.dash > 0) speed = 22;
        vx = this.stepBack > 0 ? -14 : input.x * speed;
        vz = this.dash > 0 ? -p.hand * 13 : input.z * speed;
        if (!offense && input.guard && dist(this.owner, p) < 8) {
          vx += (this.owner.x - 3 - p.x) * 2;
          vz += (this.owner.z - p.z) * 2;
        }
      } else {
        let x, z;
        if (this.flight?.kind === "rebound" && this.rebounders.has(i)) {
          x = this.flight.to.x;
          z = this.flight.to.z;
        } else if (i === this.helper) {
          if (offense && this.rollTime > 0) {
            x = 39;
            z = this.owner.z >= 0 ? -3 : 3;
          } else {
            x = this.owner.x + dir * (offense ? 3.8 : 1.7);
            z = this.owner.z + (this.owner.z > 0 ? -1.85 : 1.85);
          }
        } else if (offense) {
          const cut =
            (lane === 3 || lane === 4) && Math.sin(this.time * 1.7 + i) > 0;
          x =
            dir *
            Math.min(
              [16, 34, 34, cut ? 39 : 24, cut ? 38 : 26][lane]!,
              ballX + (lane === 0 ? -9 : 18)
            );
          z = [0, -21, 21, -9, 9][lane]! + Math.sin(this.time + i) * 2;
          if (i === this.handler) {
            if (this.settingUp) {
              x = dir * (lane === 0 ? 14 : 21);
              z =
                (lane === 0 ? 0 : lane % 2 === 1 ? -13 : 13) +
                Math.sin(this.time * 1.2) * 4;
            } else {
              x = dir * (this.attacks > 0 ? 40 : 26);
              z = Math.sin(this.time * 1.4) * 5;
            }
          } else if (dist({ x, z }, this.owner) < 10) {
            z = clamp(z + (z >= this.owner.z ? 10 : -10), -22, 22);
            x -= dir * 5;
          }
        } else {
          const mark = this.players[side * 5 + lane]!;
          const distance = dist(mark, hoop(this.handler)) || 1;
          const cushion = clamp(distance * 0.19, 2, 9);
          x = mark.x + ((rimX * dir - mark.x) * cushion) / distance;
          z = mark.z * (1 - cushion / distance);
          if (
            (this.charge > 0.36 || this.faking) &&
            distance < 30 &&
            dist(mark, p) < 5 &&
            this.handler % 5 === lane &&
            p.jump === 0
          )
            p.jump = 0.56;
        }
        const speed = offense ? 13.8 : 14.7;
        const factor = Math.min(4, speed / (Math.hypot(x - p.x, z - p.z) || 1));
        vx = (x - p.x) * factor;
        vz = (z - p.z) * factor;
      }
      if (p.follow > 0) {
        vx = 0;
        vz = 0;
        if (
          i === this.handler &&
          this.flight?.dunk &&
          this.flight.kind === "shot"
        ) {
          const dx = hoop(i).x - p.x;
          vx = (dx - direction(i) * 1.15) * 10;
          vz = -p.z * 10;
        }
      }
      const blend = 1 - Math.exp(-dt * (i === this.selected ? 15 : 8));
      p.vx += (vx - p.vx) * blend;
      p.vz += (vz - p.vz) * blend;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const pace = Math.hypot(p.vx, p.vz);
      p.stride += pace * dt * 0.68;
      const receiver = this.flight?.receiver ?? -1;
      const passing = i === this.handler && receiver >= 0;
      const face = passing
        ? this.players[receiver]!
        : i === this.handler
          ? hoop(i)
          : this.owner;
      const running =
        pace > 3 &&
        offense &&
        !(this.charge && i === this.handler) &&
        !passing &&
        receiver !== i;
      const angle =
        i === this.handler && this.posting
          ? Math.atan2(p.x - face.x, p.z - face.z)
          : running
            ? Math.atan2(p.vx, p.vz)
            : Math.atan2(face.x - p.x, face.z - p.z);
      const delta = angle - p.yaw;
      if (p.follow === 0)
        p.yaw +=
          Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.min(1, dt * 16);
    }
    for (let i = 0; i < 10; i++) {
      const a = this.players[i]!;
      for (let j = i + 1; j < 10; j++) {
        const b = this.players[j]!,
          d = dist(a, b);
        if (d >= 2.6) continue;
        const push = (2.6 - d) * 0.5;
        const dx = d ? (a.x - b.x) / d : 1,
          dz = d ? (a.z - b.z) / d : 0;
        const setScreen =
          this.attacking && this.helper === i && this.rollTime <= 0 && j >= 5;
        const resist =
          setScreen ||
          (i === this.selected &&
            (this.planted ||
              this.posting ||
              (input.guard && this.flight?.kind === "rebound")));
        const weight = resist ? 0.2 : 1;
        a.x += dx * push * weight;
        a.z += dz * push * weight;
        b.x -= dx * push * (2 - weight);
        b.z -= dz * push * (2 - weight);
      }
      a.x = clamp(a.x, -45.6, 45.6);
      a.z = clamp(a.z, -23.6, 23.6);
    }
  }
  private support(input: Controls, old: Controls, dt: number) {
    if (input.screen && !old.screen && !this.flight) {
      this.helper = this.attacking
        ? this.handler === 4
          ? 3
          : 4
        : this.closest(this.owner, 0, this.selected);
      this.rollTime = 0;
      this.announce(this.attacking ? "Screen coming" : "Double team", 0.8);
    }
    if (!input.screen && old.screen && this.helper >= 0) {
      if (this.attacking) this.rollTime = 1.8;
      else this.helper = -1;
    }
    if (this.rollTime > 0 && (this.rollTime -= dt) <= 0) this.helper = -1;
  }
  private iconAction(input: Controls, old: Controls) {
    if (input.icons && !old.icons && !this.flight) this.icons = !this.icons;
    if (!this.icons) return false;
    this.charge = 0;
    if (
      this.attacking &&
      input.icons &&
      (input.cross || input.stickUp || input.stickDown)
    ) {
      const stick = {
        x: input.cross,
        z: Number(input.stickDown) - Number(input.stickUp)
      };
      this.passTo(
        this.aim(input.baseline ? { x: -stick.z, z: stick.x } : stick),
        "pass"
      );
      return true;
    }
    const dest = input.receiver;
    if (dest >= 0 && dest < 5 && dest !== old.receiver) {
      this.icons = false;
      if (!this.attacking) this.selected = dest;
      else if (dest !== this.handler) this.passTo(dest, "pass");
      this.shotArmed = false;
    }
    return true;
  }
  private defend(input: Controls, old: Controls, dt: number) {
    if (input.pass && !old.pass)
      this.selected = this.closest(this.ball, 0, this.selected);
    const p = this.controlled;
    this.braced = input.bounce && !this.flight ? this.braced + dt : 0;
    if (
      this.planted &&
      dist(this.owner, p) < 2.86 &&
      this.owner.vx < -4 &&
      this.owner.x > p.x
    ) {
      this.sound("whistle");
      this.change(this.selected, "Charge");
      return;
    }
    if (input.contest && !old.contest && p.jump === 0) p.jump = 0.66;
    const reach =
      (input.shoot && !old.shoot) || (input.cross && input.cross !== old.cross);
    if (reach && this.cutTime <= 0) {
      this.cutTime = 0.85;
      p.reach = 0.32;
      this.sound("step");
      if (!this.flight && dist(p, this.ball) < 3.5 && this.random() < 0.64)
        this.change(this.selected, "Steal");
    }
  }
  private attack(input: Controls, old: Controls, dt: number) {
    const range = dist(this.owner, hoop(this.handler));
    const driving = input.x > 0.15 || this.owner.vx > 3;
    if (
      !this.charge &&
      this.shotArmed &&
      driving &&
      range < 7 &&
      (input.stickUp || (input.sprint && (input.cross || input.shoot)))
    ) {
      this.charge = release;
      this.shoot(input.sprint);
      return;
    }
    if (
      input.cross &&
      input.cross !== old.cross &&
      this.cutTime <= 0 &&
      !this.charge
    ) {
      this.crossFrom = this.owner.dribbleSide;
      this.crossAge = 0;
      this.behind = input.stickDown;
      this.owner.hand = -Math.sign(input.cross);
      this.cutTime = 0.42;
      this.dash = 0.19;
      this.sound("step");
    }
    const rhythmRelease = old.stickDown && input.stickUp && this.charge > 0;
    const shooting =
      !rhythmRelease &&
      !(input.stickDown && this.behind && this.crossAge < 0.38) &&
      (input.shoot || (input.stickUp && !driving));
    if (shooting && this.shotArmed) {
      this.fakeTime = 0;
      this.charge += dt;
    }
    if (this.charge && (!shooting || this.charge >= 1.1)) {
      if (this.charge < 0.18) {
        if (old.stickDown) this.stepBack = 0.23;
        else this.fakeTime = 0.32;
        this.charge = 0;
      } else this.shoot(input.sprint);
    } else if (
      !this.charge &&
      ((input.pass && !old.pass) ||
        (input.bounce && !old.bounce) ||
        (input.lob && !old.lob))
    ) {
      if (input.lob && input.bounce) {
        this.owner.reach = 0.27;
        this.announce("Pass fake", 0.55);
        return;
      }
      this.passTo(
        this.aim(input),
        input.lob ? "lob" : input.bounce ? "bounce" : "pass"
      );
    }
  }
  private violation(message: string) {
    this.sound("whistle");
    this.announce(message);
    // Rule 2-11.6.b.7/d.6 uses the receiving team's inbound location.
    const frontcourt = this.owner.x * direction(this.handler) <= 0;
    this.checkBall(this.attacking ? 1 : 0, frontcourt);
    if (frontcourt) this.clock = 20;
  }
  tick(dt: number, input: Controls) {
    if (this.winner !== null || this.intermission || this.timeout) return;
    // Only a released try can outlive a horn. A gather still belongs to
    // the shooter. Compare release to the exact deadline inside this frame.
    const shot = this.flight?.kind === "shot" ? this.flight : null;
    const releasedBefore = (deadline: number) =>
      shot && shot.elapsed + deadline > 1e-7;
    if (!this.remaining) {
      this.advanceBall(dt);
      if (this.flight?.kind !== "shot") this.finishPeriod();
      return;
    }
    if (!this.stoppedAfterGoal) {
      const before = this.remaining;
      this.remaining = countdown(before, dt);
      if (!this.remaining) {
        this.sound("horn");
        if (!releasedBefore(Math.min(before, this.clock)))
          return this.finishPeriod();
        this.advanceBall(dt);
        if (this.flight?.kind !== "shot") this.finishPeriod();
        return;
      }
    }
    const old = this.last;
    this.last = input;
    this.time += dt;
    this.messageTime -= dt;
    this.cutTime -= dt;
    this.dash -= dt;
    if (this.dead) {
      this.ball.y = Math.max(0.45, this.ball.y - dt * 19);
      this.resetTime -= dt;
      if (this.resetTime <= 0) this.checkBall(this.attacking ? 1 : 0);
      return;
    }
    if (!this.rimContact) {
      const before = this.clock;
      this.clock = countdown(before, dt);
      if (!this.clock && !releasedBefore(before))
        return this.violation("Shot clock violation");
    }
    if (!(shot && shot.elapsed >= 0) && this.flight?.kind !== "rebound") {
      if (!this.flight) {
        const x = this.owner.x * direction(this.handler);
        if (x > 0) this.frontcourt = true;
        else if (this.frontcourt) return this.violation("Backcourt violation");
      }
      if (!this.frontcourt) {
        this.backcourt = countdown(this.backcourt, dt);
        if (!this.backcourt) return this.violation("10-second violation");
      }
    }
    this.recovery = Math.hypot(input.x, input.z) > 0.1 ? 0 : this.recovery + dt;
    this.fakeTime -= dt;
    this.stepBack -= dt;
    if (!input.shoot && !input.stickUp && !input.cross) this.shotArmed = true;
    this.passTarget =
      this.attacking && !this.flight && Math.hypot(input.x, input.z) > 0.25
        ? this.aim(input)
        : -1;
    this.support(input, old, dt);
    const picking = this.iconAction(input, old);
    if (!this.attacking) {
      if (!picking) this.defend(input, old, dt);
      if (!this.attacking && !this.flight) this.cpu();
    } else if (!picking) {
      if (!this.flight) this.attack(input, old, dt);
      else if (this.flight.kind === "rebound" && input.contest && !old.contest)
        this.controlled.jump = 0.66;
    }
    this.move(dt, input);
    if (this.flight) this.advanceBall(dt);
    else this.dribble(dt);
  }
}
