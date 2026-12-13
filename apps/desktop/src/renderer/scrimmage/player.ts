import * as T from "three";
import {
  resolveCharacterAppearance,
  stableCharacterHash
} from "../character-appearance.js";
import { clamp, type Game, type Player } from "./game.js";
import { ink, mesh, paint } from "./arena.js";

const down = new T.Vector3(0, -1, 0);
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
function segment(
  bone: T.Group,
  from: T.Vector3,
  to: T.Vector3,
  length: number
) {
  const axis = to.clone().sub(from);
  bone.position.copy(from);
  bone.scale.y = axis.length() / length;
  bone.quaternion.setFromUnitVectors(down, axis.normalize());
}
// Solve a two-link chain in the bend plane. Clamp the target to the limb's reach.
function reach(
  a: T.Group,
  b: T.Group,
  base: T.Vector3,
  end: T.Vector3,
  pole: T.Vector3,
  upper: number,
  lower: number
) {
  const axis = end.clone().sub(base);
  const d = clamp(axis.length(), 0.35, upper + lower - 0.005);
  axis.normalize();
  end.copy(base).addScaledVector(axis, d);
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const bend = pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  const mid = base
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(
      bend,
      Math.sqrt(Math.max(0, upper * upper - along * along))
    );
  segment(a, base, mid, upper);
  segment(b, mid, end, lower);
}

export function athlete(
  scene: T.Scene,
  player: Player,
  color: string,
  trim: string,
  index: number,
  school: string
) {
  const root = new T.Group();
  scene.add(root);
  const appearance = resolveCharacterAppearance(player.id, "player");
  const seed = stableCharacterHash(player.id);
  const material = (tint: string) => new T.MeshLambertMaterial({ color: tint });
  const skin = material(
    ["#ffcea1", "#e5a574", "#c47e51", "#975034", "#703720", "#522819"][
      appearance.skinTone - 1
    ]!
  );
  const hair = material(
    ["#1d1417", "#30201c", "#55301e", "#834224", "#20191e"][
      appearance.hairColor - 1
    ]!
  );
  const jersey = material(color),
    stripe = material(trim),
    white = material("#fffbef"),
    dark = material("#152336");
  const unit = new T.SphereGeometry(1, 14, 10);
  function oval(
    parent: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) {
    const o = mesh(parent, unit, m, x, y, z);
    o.scale.set(w, h, d);
    return o;
  }
  function joint(parent: T.Object3D, x = 0, y = 0, z = 0) {
    const j = new T.Group();
    parent.add(j);
    j.position.set(x, y, z);
    return j;
  }
  function band(
    parent: T.Object3D,
    m: T.Material,
    y: number,
    r1: number,
    r2: number,
    h: number,
    depth = 1
  ) {
    const o = mesh(parent, new T.CylinderGeometry(r1, r2, h, 16), m, 0, y);
    o.scale.z = depth;
    return o;
  }
  const chest = joint(root);
  const build = clamp((player.weightPounds - 195) / 350, -0.1, 0.15);
  // A flared jersey over the hips and a separate shoulder yoke.
  band(chest, jersey, 0.96, 0.87, 0.715, 1.54, 0.65);
  band(chest, jersey, 0.12, 0.713, 0.79, 0.37, 0.68);
  band(chest, stripe, 0.015, 0.77, 0.79, 0.085, 0.7);
  oval(chest, jersey, 0, 1.74, 0, 0.935, 0.34, 0.519);
  oval(chest, stripe, 0, 2.015, 0, 0.418, 0.095, 0.376);
  oval(chest, skin, 0, 2.138, 0, 0.296, 0.38, 0.266);
  for (const s of [-1, 1]) {
    const piping = mesh(
      chest,
      new T.BoxGeometry(0.108, 1.62, 0.315),
      stripe,
      0.778 * s,
      0.925,
      0
    );
    piping.rotation.z = -s * 0.092;
  }
  const head = joint(chest, 0, 2.685, 0.095);
  oval(head, skin, 0, 0, 0, 0.493, 0.585, 0.49);
  oval(head, skin, 0, -0.192, 0.077, 0.431, 0.417, 0.425);
  oval(head, hair, 0, 0.119, -0.22, 0.491, 0.483, 0.343);
  const cut = appearance.hairStyle;
  oval(head, hair, 0, 0.36, -0.045, 0.526, cut === 1 ? 0.266 : 0.365, 0.535);
  if (cut === 2 || cut === 4 || cut === 6) {
    for (let i = 0; i < 11; i++) {
      const a = (i * 2 * Math.PI) / 11;
      oval(
        head,
        hair,
        0.379 * Math.cos(a),
        0.5 + 0.063 * Math.sin(i * 7),
        0.39 * Math.sin(a),
        0.176,
        cut === 4 ? 0.34 : 0.21,
        0.188
      );
    }
  } else if (cut === 5) {
    oval(head, hair, 0, 0.655, -0.31, 0.31, 0.293, 0.33);
  } else if (cut === 3) {
    for (let i = -2; i <= 2; i++)
      oval(
        head,
        hair,
        i * 0.17,
        0.51 - Math.abs(i) * 0.043,
        -0.055,
        0.114,
        0.21,
        0.481
      );
  }
  if (appearance.accessory === 1 || index === 0)
    band(head, index < 5 ? stripe : white, 0.225, 0.528, 0.53, 0.141, 1.014);
  const face = material("#2b1916");
  oval(head, skin, 0, -0.113, 0.48, 0.086, 0.094, 0.084);
  oval(head, face, 0, -0.292, 0.48, 0.117, 0.022, 0.025);
  if (appearance.facialHair > 1)
    oval(head, hair, 0, -0.41, 0.147, 0.346, 0.231, 0.337);
  for (const s of [-1, 1]) {
    oval(head, skin, 0.47 * s, -0.044, 0, 0.079, 0.149, 0.097);
    oval(head, face, s * 0.197, -0.018, 0.448, 0.055, 0.073, 0.042);
    oval(head, hair, s * 0.198, 0.104, 0.445, 0.125, 0.032, 0.033).rotation.z =
      s * 0.17;
    const map = paint(256, 256, (c) => {
      c.fillStyle = ink(color);
      c.textAlign = "center";
      c.font = '900 196px "Barlow Condensed", sans-serif';
      c.fillText(player.jerseyNumber, 128, 222, 223);
      c.font = '900 37px "Archivo Variable",sans-serif';
      c.fillText(
        (s < 0 ? player.lastName : school).toUpperCase(),
        128,
        53,
        246
      );
    });
    const badge = new T.MeshBasicMaterial({
      map,
      transparent: true,
      alphaTest: 0.4
    });
    const panel = mesh(
      chest,
      new T.PlaneGeometry(1.28, 1.36),
      badge,
      0,
      1.13,
      0.559 * s
    );
    panel.rotation.y = s < 0 ? Math.PI : 0;
    panel.rotation.x = 0.077 * s;
  }
  const limbs = [-1, 1].map((s) => {
    const arm = joint(root),
      forearm = joint(root),
      hand = joint(root),
      leg = joint(root),
      shin = joint(root),
      shoe = joint(root);
    const sleeve = appearance.accessory === 2 && s === 1 ? dark : skin;
    oval(arm, skin, 0, -0.1, 0, 0.31, 0.34, 0.31);
    band(arm, sleeve, -0.622, 0.282, 0.205, 1.02, 1.04);
    oval(forearm, sleeve, 0, -0.036, 0, 0.209, 0.23, 0.215);
    band(forearm, sleeve, -0.512, 0.23, 0.145, 1.04, 1);
    if ((seed + (s === 1 ? 1 : 0)) % 3 === 0)
      band(forearm, stripe, -0.859, 0.178, 0.174, 0.166);
    oval(hand, skin, 0, 0, 0, 0.174, 0.248, 0.178);
    const tights = seed % 4 === 2 || (seed % 4 === 1 && s === -1) ? dark : skin;
    band(leg, tights, -0.99, 0.34, 0.257, 1.15, 1.1);
    band(leg, jersey, -0.461, 0.444, 0.452, 1.065, 1.19);
    band(leg, stripe, -0.949, 0.455, 0.46, 0.126, 1.2);
    mesh(leg, new T.BoxGeometry(0.074, 1, 0.172), stripe, s * 0.427, -0.435, 0);
    oval(shin, tights, 0, -0.021, 0.026, 0.27, 0.275, 0.28);
    band(shin, tights, -0.68, 0.267, 0.163, 1.32);
    band(shin, white, -1.19, 0.212, 0.184, 0.614);
    band(shin, stripe, -0.99, 0.222, 0.22, 0.07);
    oval(
      shoe,
      seed % 3 === 0 ? stripe : white,
      0,
      -0.021,
      0.186,
      0.291,
      0.216,
      0.526
    );
    oval(shoe, white, 0, 0.059, -0.05, 0.265, 0.228, 0.316);
    oval(
      shoe,
      index % 2 ? stripe : dark,
      0,
      -0.168,
      0.171,
      0.299,
      0.104,
      0.544
    );
    mesh(
      shoe,
      new T.BoxGeometry(0.548, 0.113, 0.13),
      stripe,
      0,
      0.019,
      0.21
    ).rotation.x = 0.31;
    return { arm, forearm, hand, leg, shin, shoe, s };
  });
  const size = player.heightInches / 78;
  root.scale.setScalar(size);
  chest.scale.x = 1 + build;
  root.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = true;
  });
  const hands = limbs.map(({ s }) => v(s, 3, 0.7));
  return (game: Game, dt: number) => {
    const p = game.players[index]!,
      owner = index === game.handler;
    const pace = Math.hypot(p.vx, p.vz);
    const run = Math.min(1, pace / 13),
      phase = p.stride;
    const defense = index < 5 !== game.attacking;
    const jump = Math.sin((Math.PI * p.jump) / 0.66);
    const shooting = p.follow > 0;
    const load = owner && (game.charge > 0 || game.faking);
    const dunk = owner && game.flight?.kind === "shot" && game.flight.dunk;
    const brace =
      (index === game.selected && game.planted) ||
      (game.screener === index && game.attacking && pace < 2);
    const posting = owner && game.posting;
    const wave = Math.sin(phase);
    const breath = Math.sin(game.time * 2.9 + index * 1.14);
    const crouch = load
      ? 0.47
      : brace || posting
        ? 0.43
        : defense
          ? 0.35
          : owner
            ? 0.24
            : 0.11;
    const up = jump * (dunk ? 2.67 : 1.66);
    const hip =
      3.17 -
      crouch * (1 - jump) +
      0.024 * breath -
      run * 0.115 * (1 - Math.abs(wave));
    const twist =
      run * wave * 0.19 +
      (owner && !game.flight?.kind ? p.dribbleSide * 0.16 : 0);
    const lean = shooting
      ? -0.085
      : load
        ? 0.07
        : (defense ? 0.22 : 0.123) + run * 0.22 + (owner ? 0.092 : 0);
    root.position.set(p.x, up * size, p.z);
    root.rotation.y = p.yaw;
    chest.position.set(0.09 * wave * run, hip, 0);
    chest.rotation.set(lean, twist, run * wave * 0.05);
    head.rotation.set(-lean * 0.81 - 0.06, -twist * 0.55, -0.03 * wave * run);
    const sin = Math.sin(p.yaw),
      cos = Math.cos(p.yaw);
    const localX = (p.vx * cos - p.vz * sin) / (pace || 1),
      localZ = (p.vx * sin + p.vz * cos) / (pace || 1);
    const dx = game.ball.x - p.x,
      dz = game.ball.z - p.z;
    const ball = v(
      (dx * cos - dz * sin) / size,
      game.ball.y / size - up,
      (dx * sin + dz * cos) / size
    );
    const receiving =
      game.flight?.receiver === index &&
      game.flight.elapsed > game.flight.duration * 0.53;
    const passing =
      owner &&
      game.flight &&
      game.flight.receiver >= 0 &&
      game.flight.elapsed < 0.2;
    for (const [
      k,
      { s, leg, shin, shoe, arm, forearm, hand }
    ] of limbs.entries()) {
      const stride = run * s * wave;
      const lift = Math.max(0, Math.cos(phase) * s) * run;
      const split = (defense ? 0.87 : owner ? 0.69 : 0.53) * (1 - 0.32 * run);
      const foot = v(
        s * split + localX * stride * 0.82,
        0.27 + lift * (0.59 + 0.26 * run) + jump * 0.23,
        localZ * stride * 1.12 - 0.22 * s * (1 - run) - jump * 0.56
      );
      reach(
        leg,
        shin,
        v(0.391 * s, hip, 0),
        foot,
        v(s * 0.24, 0, 1),
        1.55,
        1.51
      );
      shoe.position.copy(foot);
      shoe.rotation.set(
        0.54 * lift + 0.38 * jump,
        s * (0.16 + 0.15 * (defense ? 1 : 0)),
        0
      );
      const shoulder = v(0.864 * s * (1 + build), 1.824, 0)
        .applyQuaternion(chest.quaternion)
        .add(chest.position);
      let target = v(1.01 * s, hip + 0.18 + run * 0.66, 0.71 - stride * 1.17);
      const guided =
        owner &&
        !game.flight &&
        !game.dead &&
        (load || s * p.dribbleSide > -0.08);
      if (shooting) {
        const snap = clamp((0.8 - p.follow) / 0.205, 0, 1),
          fade = clamp((p.follow - 0.13) / 0.27, 0, 1);
        target = v(
          0.38 * s,
          hip + (2.9 + snap * 1.05) * fade,
          1.25 - 0.35 * snap
        );
        if (dunk) target.z = 1.35;
      } else if (passing || receiving) {
        const extent = passing
          ? clamp((game.flight!.elapsed + 0.16) * 6, 0, 1)
          : 0.63;
        target = v(0.38 * s, hip + 1.17, 1.12 + 1.29 * extent);
      } else if (guided) {
        target = ball.clone();
        target.x += load ? 0.36 * s : 0;
        target.y = load
          ? target.y - 0.23
          : Math.max(hip + 0.18, target.y + 0.42);
        if (!load) target.z += 0.05;
      } else if (jump > 0.02 || (game.handsUp && index === game.selected)) {
        target = v(s * 0.97, hip + 3.94, 0.79);
      } else if (brace) {
        target = v(s * 0.21, hip + 0.88, 0.94);
      } else if (defense) {
        target = v(
          s * (2.34 - 0.62 * run),
          hip + 1.03 + s * 0.41 + 0.17 * breath,
          1.31 - 0.44 * stride
        );
      } else if (owner) {
        target = v(s * 1.42, hip + 0.87, 1.38);
      }
      if (p.reach > 0 && !passing) {
        target = v(s * 0.56, hip + 1.19, 2.38);
      }
      const smooth = hands[k]!;
      smooth.lerp(
        target,
        dt === 0
          ? 1
          : 1 - Math.exp(-dt * (guided || shooting || passing ? 34 : 20))
      );
      const end = smooth.clone();
      reach(arm, forearm, shoulder, end, v(s * 0.66, -1, -0.76), 1.14, 1.143);
      hand.position.copy(end);
      hand.rotation.x = shooting ? -0.43 : guided ? -1.43 : -0.8;
    }
  };
}
