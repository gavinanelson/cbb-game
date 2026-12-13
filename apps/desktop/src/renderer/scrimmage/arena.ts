import * as T from "three";
import type { ProgramView } from "@cbb/contracts";
import {
  conferenceMarkAssetUrl,
  divisionOneSchool,
  programMarkAssetUrl,
  programMonogram
} from "../program-mark.js";
import { venueFor } from "./venue.js";
import { rimX, arc } from "./game.js";

export function mesh(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: T.Material,
  x = 0,
  y = 0,
  z = 0
) {
  const m = new T.Mesh(geometry, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
export function paint(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
function noise(seed = 582) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function ink(color: string) {
  const c = new T.Color(color);
  return c.r * 0.21 + c.g * 0.72 + c.b * 0.07 > 0.32 ? "#102039" : "#fffaf1";
}
export interface CourtArt {
  school: HTMLImageElement | undefined;
  league: HTMLImageElement | undefined;
}

async function loadArt(src: string | undefined) {
  if (!src) return undefined;
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    return image;
  } catch {
    return undefined;
  }
}

export async function loadCourtArt(home: ProgramView): Promise<CourtArt> {
  const [school, league] = await Promise.all([
    loadArt(
      divisionOneSchool(home.id, home.displayName)
        ? programMarkAssetUrl(home.id, home.displayName)
        : undefined
    ),
    loadArt(conferenceMarkAssetUrl(home.conferenceId, home.conferenceName))
  ]);
  return { school, league };
}

function parquet(home: ProgramView, art: CourtArt) {
  const venue = venueFor(home);
  const random = noise(venue.seed);
  const navy = "#112239",
    white = "#fffaf2";
  const color = new T.Color(home.primaryColor)
    .lerp(new T.Color(navy), 0.36)
    .getStyle();
  return paint(3584, 2048, (c) => {
    c.translate(1792, 1024);
    c.scale(32, 32);
    c.fillStyle = navy;
    c.fillRect(-56, -32, 112, 64);
    c.fillStyle = color;
    c.fillRect(-52, -28, 104, 56);
    c.save();
    c.beginPath();
    c.rect(-47, -25, 94, 50);
    c.clip();
    c.fillStyle = "#b28055";
    c.fillRect(-47, -25, 94, 50);
    for (let row = -50; row < 50; row++) {
      for (let x = -56 - random() * 6; x < 48;) {
        const y = row * 0.5,
          w = 4 + random() * 5;
        const shade = random() * 11 + venue.parquet * 1.3;
        c.fillStyle =
          "hsl(" +
          (30 + venue.parquet + random() * 2) +
          " 61% " +
          (67 + shade) +
          "%)";
        c.fillRect(x, y, w - 0.012, 0.487);
        for (let i = 0; i < 12; i++) {
          c.fillStyle = i % 2 ? "#ffe6aa44" : "#7740111c";
          c.fillRect(
            x + random() * 0.75,
            y + random() * 0.49,
            random() * (w - 0.85),
            0.02
          );
        }
        x += w;
      }
    }
    // Reflected banks of overhead lights along the varnish.
    for (let j = 0; j < 4; j++) {
      const x = -39 + j * 26;
      for (let i = 0; i < 330; i++) {
        const z = random() * 50 - 25;
        c.fillStyle = "rgba(255,251,229," + random() * 0.11 + ")";
        c.fillRect(x + random() * 3 - 1.5, z, random() * 3 + 0.1, 0.12);
      }
    }
    c.restore();
    function line(...coords: number[]) {
      c.beginPath();
      c.moveTo(coords[0]!, coords[1]!);
      for (let i = 2; i < coords.length; i += 2)
        c.lineTo(coords[i]!, coords[i + 1]!);
      c.stroke();
    }
    function circle(
      x: number,
      r: number,
      start = 0,
      end = 2 * Math.PI,
      fill = false
    ) {
      c.beginPath();
      c.arc(x, 0, r, start, end);
      if (fill) c.fill();
      c.stroke();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 0.18;
    c.strokeStyle = white;
    c.strokeRect(-47, -25, 94, 50);
    c.strokeStyle = navy;
    line(0, -25, 0, 25);
    c.fillStyle = color;
    circle(0, 7.45, 0, Math.PI * 2, true);
    c.strokeStyle = white;
    circle(0, 7.05);
    circle(0, 6);
    c.fillStyle = white;
    c.font = 'italic 900 7px "Archivo Variable",sans-serif';
    if (art.school) {
      c.drawImage(art.school, -5.25, -5.25, 10.5, 10.5);
    } else {
      c.fillText(programMonogram(home.shortName), -0.3, 0.3, 10);
    }
    for (let side = 0; side < 2; side++) {
      c.save();
      if (side) c.rotate(Math.PI);
      if (art.league) c.drawImage(art.league, 8, 13, 7, 7);
      c.strokeStyle = navy;
      const angle = Math.asin(21.65 / arc),
        dx = rimX - Math.cos(angle) * arc;
      line(47, -21.65, dx, -21.65);
      circle(rimX, arc, Math.PI - angle, Math.PI + angle);
      line(dx, 21.65, 47, 21.65);
      circle(28, 6, Math.PI / 2, Math.PI * 1.5);
      c.fillStyle = color;
      c.fillRect(28, -6, 19, 12);
      c.fillStyle = home.secondaryColor;
      c.fillRect(28, -6, 19, 0.35);
      c.fillRect(28, 5.65, 19, 0.35);
      c.strokeStyle = white;
      c.strokeRect(28, -6, 19, 12);
      c.setLineDash([0.7, 0.65]);
      circle(28, 6, -Math.PI / 2, Math.PI / 2);
      c.setLineDash([]);
      circle(rimX, 4, Math.PI / 2, Math.PI * 1.5);
      line(rimX, -4, 43, -4);
      line(rimX, 4, 43, 4);
      for (const z of [-6, 6]) {
        for (const x of [32, 35, 38, 40]) line(x, z, x, z * 1.14);
      }
      c.fillStyle = white;
      c.font = '800 2.65px "Archivo Variable",sans-serif';
      c.fillText(home.arenaName.toUpperCase(), 0, 26.62, 39);
      c.translate(49.45, 0);
      c.rotate(Math.PI / 2);
      c.font = '900 4px "Archivo Variable",sans-serif';
      c.fillText(home.shortName.toUpperCase(), 0, 0.22, 40);
      c.restore();
    }
  });
}
function basket(scene: T.Group, side: number) {
  const root = new T.Group();
  root.position.x = side * rimX;
  if (side < 0) root.rotation.y = Math.PI;
  scene.add(root);
  const steel = new T.MeshStandardMaterial({ color: 0xd7e4ef }),
    pad = new T.MeshStandardMaterial({ color: 0x19273d });
  const orange = new T.MeshStandardMaterial({ color: 0xff4411 });
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    m: T.Material
  ) {
    return mesh(root, new T.BoxGeometry(w, h, d), m, x, y, z);
  }
  box(9, 2, 0, 3.5, 4, 3.4, pad);
  box(9, 6.6, 0, 1.5, 6, 2, pad);
  box(5.2, 10.6, 0, 8.5, 0.5, 0.65, steel).rotation.z = -0.32;
  box(
    1.25,
    10.75,
    0,
    0.1,
    3.5,
    6,
    new T.MeshPhongMaterial({
      color: 0xaaccee,
      transparent: true,
      opacity: 0.29
    })
  );
  for (const z of [-3, 3]) box(1.23, 10.75, z, 0.12, 3.55, 0.09, steel);
  for (const y of [9, 12.5]) box(1.23, y, 0, 0.12, 0.11, 6, steel);
  for (const z of [-1, 1]) box(1.17, 10.75, z, 0.07, 1.5, 0.1, steel);
  for (const y of [10, 11.5]) box(1.17, y, 0, 0.07, 0.1, 2, steel);
  box(1, 10, 0, 0.47, 0.14, 0.5, orange);
  mesh(
    root,
    new T.TorusGeometry(0.76, 0.056, 8, 48),
    orange,
    0,
    10
  ).rotation.x = Math.PI / 2;
  const strands: T.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    for (const d of [-1, 1]) {
      const a = (i * Math.PI) / 6;
      strands.push(
        new T.Vector3(0.75 * Math.cos(a), 10, 0.75 * Math.sin(a)),
        new T.Vector3(0.49 * Math.cos(a + d), 8.59, 0.49 * Math.sin(a + d))
      );
    }
  }
  const net = new T.Group();
  root.add(net);
  net.position.y = 10;
  net.add(
    new T.LineSegments(
      new T.BufferGeometry().setFromPoints(strands),
      new T.LineBasicMaterial({ color: 0xffffff })
    )
  );
  net.children[0]!.position.y = -10;
  mesh(
    net,
    new T.TorusGeometry(0.49, 0.023, 6, 24),
    steel,
    0,
    -1.4
  ).rotation.x = Math.PI / 2;
  const clock = paint(128, 80, () => {});
  box(1.25, 13.43, 0, 0.54, 1.62, 2.45, pad);
  mesh(
    root,
    new T.PlaneGeometry(2.2, 1.4),
    new T.MeshBasicMaterial({ map: clock }),
    0.952,
    13.43
  ).rotation.y = -Math.PI / 2;
  let last = "";
  function update(time: string, swish: boolean, ballY: number) {
    const stretch = swish ? Math.max(0, 1 - Math.abs(8 - ballY) * 0.3) : 0;
    net.scale.set(1 + stretch * 0.18, 1 + stretch * 0.34, 1 + stretch * 0.18);
    if (last === time) return;
    last = time;
    const ctx = clock.image.getContext("2d")!;
    ctx.fillStyle = "#0a0c12";
    ctx.fillRect(0, 0, 128, 80);
    ctx.font = '700 81px "Barlow Condensed",sans-serif';
    ctx.fillStyle = "#ff693e";
    ctx.textAlign = "center";
    ctx.fillText(last, 64, 69, 120);
    clock.needsUpdate = true;
  }
  return { root, update };
}
export function arena(scene: T.Group, home: ProgramView, art: CourtArt) {
  const floor = mesh(
    scene,
    new T.PlaneGeometry(112, 64),
    new T.MeshPhongMaterial({
      map: parquet(home, art),
      shininess: 52,
      specular: 0x35291f
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const right = basket(scene, 1),
    left = basket(scene, -1);
  const venue = venueFor(home),
    random = noise(venue.seed);
  const navy = "#0a1830",
    accent = home.primaryColor;
  const wood = new T.MeshLambertMaterial({
    color: venue.type === "gym" ? 0x453339 : 0x202d43
  });
  const deck = new T.MeshLambertMaterial({ color: 0x152139 });
  const aisle = new T.MeshLambertMaterial({ color: 0x455069 });
  const edge = new T.MeshLambertMaterial({ color: accent });
  const body = new T.InstancedMesh(
    new T.CapsuleGeometry(0.756, 0.76, 3, 8),
    new T.MeshLambertMaterial(),
    venue.rows * 240
  );
  const heads = new T.InstancedMesh(
    new T.SphereGeometry(0.485, 7, 5),
    new T.MeshLambertMaterial(),
    body.instanceMatrix.count
  );
  const hair = new T.InstancedMesh(
    new T.SphereGeometry(0.514, 7, 4, 0, Math.PI * 2, 0, 1.36),
    new T.MeshLambertMaterial(),
    body.instanceMatrix.count
  );
  const arms = new T.InstancedMesh(
    new T.CylinderGeometry(0.138, 0.169, 1.62, 6),
    new T.MeshLambertMaterial(),
    1600
  );
  const sticks = new T.InstancedMesh(
    new T.CylinderGeometry(0.172, 0.134, 1.96, 6),
    new T.MeshLambertMaterial(),
    1600
  );
  const students: {
    x: number;
    y: number;
    z: number;
    side: number;
    phase: number;
    hasStick: boolean;
    sign: number;
  }[] = [];
  const model = new T.Object3D();
  let count = 0;
  const shirts = [
    accent,
    accent,
    home.secondaryColor,
    "#415071",
    "#cad0d7",
    "#576583",
    "#1f3152"
  ];
  const skin = ["#a76845", "#df9265", "#d4a685", "#5e3827", "#bf8152"];
  function board(
    text: string,
    background: string,
    fg: string,
    w: number,
    h: number
  ) {
    const map = paint(1024, 128, (c) => {
      c.fillStyle = background;
      c.fillRect(0, 0, 1024, 128);
      c.fillStyle = fg;
      c.font = 'italic 900 82px "Archivo Variable",sans-serif';
      c.textAlign = "center";
      c.fillText(text.toUpperCase(), 512, 94, 962);
    });
    return {
      mat: new T.MeshBasicMaterial({ map }),
      geo: new T.PlaneGeometry(w, h)
    };
  }
  const school = board(
    home.shortName + "   /   BASKETBALL",
    navy,
    "#fff6e4",
    27,
    2.64
  );
  const venueSign = board(home.arenaName, "#111e36", "#e9efff", 32, 2.74);
  const studentsSign = board(venue.sectionName, accent, ink(accent), 20, 2.68);
  const chant = board("GO " + home.shortName, accent, ink(accent), 20, 2.68);
  const suite = board(home.conferenceName, navy, "#daebfa", 28, 2.28);
  function face(
    group: T.Group,
    sign: typeof school,
    x: number,
    y: number,
    z: number
  ) {
    mesh(group, sign.geo, sign.mat, x, y, z);
  }
  const animations: T.InstancedMesh[] = [body, heads, hair, arms, sticks];
  for (const side of [0, -1, 1, 2]) {
    const section = new T.Group();
    section.rotation.y = (-side * Math.PI) / 2;
    section.updateMatrix();
    scene.add(section);
    const baseline = Math.abs(side) === 1,
      base = (baseline ? 56 : 33) + venue.apron;
    const length = baseline ? 66 : 112;
    const yOf = (row: number) =>
      row * venue.rise + (venue.balcony && row > 8 ? 5 : 0);
    for (let row = 0; row < venue.rows; row++) {
      const y = yOf(row),
        z = -base - row * venue.depth;
      const upper = venue.balcony && row > 8;
      mesh(
        section,
        new T.BoxGeometry(length + row * 0.54, 1.64, venue.depth + 0.05),
        deck,
        0,
        y + 0.21,
        z
      );
      for (let x = -length / 2 + 1; x < length / 2; x += 2.04) {
        const inAisle = Math.abs(x) % 23 < 2.28;
        if (inAisle) {
          mesh(
            section,
            new T.BoxGeometry(2.04, 0.35, venue.depth),
            aisle,
            x,
            y + 0.98,
            z
          );
          continue;
        }
        const student =
          baseline &&
          row < 9 &&
          (side === venue.studentEnd
            ? Math.abs(x) < 24
            : x * venue.studentSide > 4 && Math.abs(x) < 25);
        if (!student && random() < (upper ? 0.18 : 0.074)) continue;
        const height = y + 2.06 + random() * 0.35 + (student ? 0.68 : 0);
        const px = x + random() * 0.37,
          shade = student ? 0.91 : 0.32 + random() * 0.32;
        const shirt = student
          ? random() < 0.83
            ? accent
            : ink(accent)
          : shirts[Math.floor(random() * shirts.length)]!;
        const flesh = new T.Color(
          skin[Math.floor(random() * skin.length)]!
        ).multiplyScalar(shade);
        model.position.set(px, height, z);
        model.rotation.set(0, random() * 0.55, random() * 0.15 - 0.075);
        model.scale.set(1, student ? 1.32 : 1, 0.62);
        model.updateMatrix();
        body.setMatrixAt(
          count,
          model.matrix.clone().premultiply(section.matrix)
        );
        body.setColorAt(count, new T.Color(shirt).multiplyScalar(shade));
        model.position.y += student ? 1.56 : 1.29;
        model.position.z += 0.12;
        model.scale.set(1, 1.12, 1);
        model.updateMatrix();
        const head = model.matrix.clone().premultiply(section.matrix);
        heads.setMatrixAt(count, head);
        heads.setColorAt(count, flesh);
        head.elements[13]! += 0.12;
        hair.setMatrixAt(count, head);
        hair.setColorAt(
          count,
          new T.Color(random() > 0.8 ? "#68402b" : "#1c1923").multiplyScalar(
            shade
          )
        );
        if (student) {
          for (const sign of [-1, 1]) {
            const hasStick = random() > 0.41;
            students.push({
              x: -side * z,
              y: height + 0.93,
              z: side * (px + sign * 0.64),
              side,
              phase: random() * 6.28,
              hasStick,
              sign
            });
            arms.setColorAt(students.length - 1, flesh);
            sticks.setColorAt(
              students.length - 1,
              new T.Color(random() > 0.5 ? ink(accent) : home.secondaryColor)
            );
          }
        }
        count++;
      }
    }
    // Separate baseline student blocks, scorer's table, and arena-specific upper deck.
    mesh(
      section,
      new T.BoxGeometry(length, 2.85, 0.53),
      deck,
      0,
      1.42,
      -base + 1.6
    );
    if (baseline) {
      face(
        section,
        side === venue.studentEnd ? studentsSign : chant,
        venue.studentSide * 14,
        1.48,
        -base + 1.92
      );
      face(
        section,
        side === venue.studentEnd ? chant : school,
        -venue.studentSide * 16,
        1.48,
        -base + 1.92
      );
    } else {
      face(section, venueSign, 0, 1.48, -base + 1.92);
      for (const sign of [-1, 1])
        face(section, school, sign * 31, 1.48, -base + 1.92);
    }
    if (venue.balcony) {
      const z = -base - venue.depth * 8.6,
        y = yOf(9) - 2.24;
      mesh(section, new T.BoxGeometry(length + 7, 4.25, 1.3), deck, 0, y, z);
      mesh(
        section,
        new T.BoxGeometry(length + 7, 0.3, 1.54),
        edge,
        0,
        y + 1.66,
        z
      );
      face(section, suite, 0, y, z + 0.67);
      for (const sign of [-1, 1]) face(section, school, sign * 29, y, z + 0.67);
    }
    const wall = -base - venue.rows * venue.depth;
    mesh(section, new T.BoxGeometry(length + 27, 46, 1), wood, 0, 21, wall);
    if (!venue.balcony) {
      const height = yOf(venue.rows) + 4;
      mesh(
        section,
        new T.BoxGeometry(length + 26, 0.38, 0.41),
        edge,
        0,
        height - 2.35,
        wall + 0.77
      );
      mesh(
        section,
        new T.BoxGeometry(length + 26, 0.13, 0.41),
        aisle,
        0,
        height - 2.7,
        wall + 0.77
      );
      face(section, venueSign, 0, height, wall + 0.62);
      for (const sign of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const x = sign * (19 + i * 4);
          mesh(
            section,
            new T.BoxGeometry(3.1, 7, 0.26),
            edge,
            x,
            height,
            wall + 0.86
          );
          mesh(
            section,
            new T.BoxGeometry(3.12, 0.29, 0.3),
            aisle,
            x,
            height - 2.85,
            wall + 0.9
          );
        }
      }
    }
    // Exit tunnel in the corner of a fieldhouse or bowl.
    if (baseline && venue.corner) {
      const x = -venue.studentSide * 29;
      mesh(section, new T.BoxGeometry(7, 8.2, 8), deck, x, 4.1, -base - 2.2);
      mesh(
        section,
        new T.BoxGeometry(5.8, 7, 0.1),
        new T.MeshBasicMaterial({ color: 0x050a16 }),
        x,
        3.5,
        -base + 1.88
      );
      mesh(
        section,
        new T.BoxGeometry(2.25, 0.3, 0.12),
        edge,
        x,
        7.5,
        -base + 1.9
      );
    }
  }
  body.count = heads.count = hair.count = count;
  arms.count = sticks.count = students.length;
  for (const m of animations) {
    m.frustumCulled = false;
    scene.add(m);
  }
  const mainStudents = students.length;
  const bar = new T.Object3D();
  function wave(time: number, cheer: boolean) {
    for (let i = 0; i < mainStudents; i++) {
      const s = students[i]!;
      const angle =
        s.sign *
        (0.44 +
          0.23 * Math.sin(time * 4.7 + s.phase) +
          0.17 * Math.sin(time * 3 + s.z * 0.12));
      const height = cheer ? 1 : 0.67 + 0.22 * Math.sin(time * 3.4 + s.phase);
      const x = s.x - s.side * 0.51;
      bar.rotation.set(angle, 0, s.side * 0.24);
      bar.scale.set(1, height, 1);
      bar.position.set(x, s.y + 0.58 * height, s.z + Math.sin(angle) * 0.69);
      bar.updateMatrix();
      arms.setMatrixAt(i, bar.matrix);
      if (s.hasStick) {
        bar.position.y += 1.4 * height;
        bar.position.x -= s.side * 0.34;
        bar.position.z += Math.sin(angle) * 1.32;
      } else bar.scale.setScalar(0);
      bar.updateMatrix();
      sticks.setMatrixAt(i, bar.matrix);
    }
    arms.instanceMatrix.needsUpdate = true;
    sticks.instanceMatrix.needsUpdate = true;
  }
  wave(0, false);
  return {
    left: left.root,
    right: right.root,
    wave,
    animate(clock: string, dead: boolean, attacking: boolean, ballY: number) {
      left.update(clock, dead && !attacking, ballY);
      right.update(clock, dead && attacking, ballY);
    }
  };
}
