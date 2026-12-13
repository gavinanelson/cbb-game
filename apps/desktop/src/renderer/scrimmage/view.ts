import { shotText } from "./timing.js";
import * as T from "three";
import type { ProgramView } from "@cbb/contracts";
import { arena, ink, mesh, paint, type CourtArt } from "./arena.js";
import { athlete } from "./player.js";
import { clamp, type Game, release, windowSize } from "./game.js";

export { loadCourtArt } from "./arena.js";

export function createView(
  canvas: HTMLCanvasElement,
  game: Game,
  teams: ProgramView[],
  home: ProgramView,
  art: CourtArt
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance"
  });
  // Remove only the stand between the lens and the players. This works at
  // either end of the floor and across the three different building depths.
  const cutaway = new T.Plane(new T.Vector3(0, 0, -1), 30);
  renderer.clippingPlanes = [cutaway];
  const scene = new T.Scene();
  scene.background = new T.Color("#091224");
  scene.fog = new T.FogExp2("#08112b", 0.0055);
  const camera = new T.PerspectiveCamera(41, 1, 0.5, 215);
  const key = new T.DirectionalLight(0xfff5dc, 2.14);
  key.position.set(16, 66, 14);
  key.castShadow = true;
  const coarsePointer =
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse)").matches;
  key.shadow.mapSize.set(
    coarsePointer ? 1024 : 2048,
    coarsePointer ? 512 : 1024
  );
  Object.assign(key.shadow.camera, {
    left: -61,
    right: 61,
    top: 44,
    bottom: -44,
    near: 1,
    far: 121
  });
  key.shadow.normalBias = 0.05;
  key.shadow.bias = -0.0003;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  scene.add(key, new T.HemisphereLight(0xe6f2ff, 0xffe4ce, 1.63));
  const building = new T.Group();
  scene.add(building);
  const baskets = arena(building, home, art);
  const dark =
    ink(teams[1]!.primaryColor) === "#102039"
      ? "#162441"
      : teams[1]!.primaryColor;
  const athletes = game.roster.map((p, i) =>
    athlete(
      scene,
      p,
      i < 5 ? "#fffdf4" : dark,
      i < 5 ? teams[0]!.primaryColor : teams[1]!.secondaryColor,
      i,
      teams[i < 5 ? 0 : 1]!.shortName
    )
  );
  const ball = mesh(
    scene,
    new T.SphereGeometry(0.42, 24, 14),
    new T.MeshPhongMaterial({ color: 0xeb5a14, shininess: 12 })
  );
  const seams = new T.MeshBasicMaterial({ color: 0x391a10 });
  for (const angle of [0, Math.PI / 2, -0.7, 0.7])
    mesh(ball, new T.TorusGeometry(0.416, 0.015, 5, 36), seams).rotation.set(
      angle === 0 ? Math.PI / 2 : 0,
      angle,
      0
    );
  ball.castShadow = true;
  const ring = mesh(
    scene,
    new T.RingGeometry(1.72, 1.98, 56),
    new T.MeshBasicMaterial({ color: 0x04ebf2 })
  );
  ring.rotation.x = -Math.PI / 2;
  const edge = mesh(
    scene,
    new T.RingGeometry(1.57, 2.1, 56),
    new T.MeshBasicMaterial({ color: 0x102033 })
  );
  edge.rotation.x = -Math.PI / 2;
  const targetMarker = mesh(
    scene,
    new T.RingGeometry(1.62, 1.79, 48),
    new T.MeshBasicMaterial({
      color: 0xfffbda,
      transparent: true,
      opacity: 0.88
    })
  );
  targetMarker.rotation.x = -Math.PI / 2;
  const shadow = mesh(
    scene,
    new T.CircleGeometry(0.46, 22),
    new T.MeshBasicMaterial({
      color: 0x241403,
      transparent: true,
      opacity: 0.45
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  const labels = game.roster.slice(0, 5).map((p) => {
    const map = paint(384, 80, (c) => {
      c.font = '800 43px "Archivo Variable",sans-serif';
      c.textAlign = "center";
      c.fillStyle = "#071630";
      c.beginPath();
      c.roundRect(2, 3, 380, 74, 15);
      c.fill();
      c.fillStyle = "#ffffff";
      c.fillText(
        p.jerseyNumber + "  " + p.lastName.toUpperCase(),
        192,
        56,
        348
      );
    });
    const sprite = new T.Sprite(
      new T.SpriteMaterial({ map, depthTest: false })
    );
    sprite.renderOrder = 8;
    scene.add(sprite);
    return sprite;
  });
  const icons = labels.map(() => {
    const sprite = new T.Sprite(new T.SpriteMaterial({ depthTest: false }));
    sprite.renderOrder = 9;
    scene.add(sprite);
    return sprite;
  });
  let iconStyle = "";
  function updateIcons(style: string) {
    if (style === iconStyle) return;
    const glyphs =
      style === "keyboard"
        ? ["1", "2", "3", "4", "5"]
        : style === "Xbox"
          ? ["A", "B", "X", "Y", "LT"]
          : ["×", "○", "□", "△", "L2"];
    icons.forEach((sprite, i) => {
      sprite.material.map?.dispose();
      sprite.material.map = paint(96, 96, (c) => {
        c.beginPath();
        c.arc(48, 48, 44, 0, Math.PI * 2);
        c.fillStyle = "#091c34";
        c.fill();
        c.strokeStyle = "#fff";
        c.lineWidth = 6;
        c.stroke();
        c.fillStyle = "#a1fff9";
        c.font = '900 52px "Archivo Variable",sans-serif';
        c.textAlign = "center";
        c.fillText(glyphs[i]!, 48, 66, 64);
      });
      sprite.material.needsUpdate = true;
    });
    iconStyle = style;
  }
  const meter = new T.Group();
  scene.add(meter);
  function bar(color: number, w: number, h: number, y: number, order: number) {
    const o = mesh(
      meter,
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color, depthTest: false, transparent: true }),
      0,
      y
    );
    o.renderOrder = order;
    return o;
  }
  bar(0x121d30, 0.83, 5.34, 2.5, 10);
  bar(0x3f586c, 0.51, 5, 2.5, 11);
  bar(0x47f898, 0.54, 10 * windowSize, 5 * release, 12);
  const cursor = bar(0xffffff, 1.15, 0.26, 0, 13);
  let lastSide = 0,
    trailX = 13,
    trailZ = 0,
    trailSpeed = 0,
    trailLateral = 0,
    zoom = 0,
    camX = 18,
    camZ = 0,
    width = 0,
    height = 0;
  let lastWave = -1;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    render(dt: number, style = iconStyle || "keyboard", trailing = false) {
      if (width !== canvas.clientWidth || height !== canvas.clientHeight) {
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        if (!width || !height) return;
        renderer.setPixelRatio(
          Math.min(
            1.45,
            window.devicePixelRatio,
            Math.sqrt(2800000 / (width * height))
          )
        );
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.fov = Math.max(
          43,
          (2 * Math.atan(0.58 / camera.aspect) * 180) / Math.PI
        );
        camera.updateProjectionMatrix();
      }
      const { controlled: p } = game;
      const inAir = game.flight?.kind === "shot";
      const focus = inAir
        ? game.owner.x * 0.52 + game.ball.x * 0.48
        : game.ball.x * 0.7 + p.x * 0.3;
      const x = clamp(focus + (game.attacking ? 8 : -8), -28, 28);
      const s = 1 - Math.exp(-dt * (reduced ? 3 : 5));
      camX += (x - camX) * s;
      camZ += ((game.ball.z + p.z) * 0.2 - camZ) * s;
      const closing = clamp((Math.abs(focus) - 18) / 20, 0, 1);
      zoom += ((reduced ? 0 : closing) - zoom) * (1 - Math.exp(-dt * 2.45));
      const separation = Math.hypot(game.ball.x - p.x, game.ball.z - p.z);
      const spread = clamp((separation - 17) * 0.49, 0, 24);
      const dir = game.attacking ? 1 : -1;
      cutaway.normal.set(trailing ? dir : 0, 0, trailing ? 0 : -1);
      cutaway.constant = trailing ? 53 : 30;
      // Swap ends at halftime without reversing controller coordinates.
      const swapped = game.period > 1;
      building.rotation.y = swapped ? Math.PI : 0;
      const right = game.attacking !== swapped;
      baskets.left.visible = !trailing || !right;
      baskets.right.visible = !trailing || right;
      if (trailing) {
        // Cut on a turnover so the stick and camera change direction together.
        const follow = clamp(
          Math.min(focus * dir + game.owner.vx * dir * 0.13, p.x * dir + 5),
          -40,
          26.5
        );
        const lateral = (game.ball.z * 0.62 + p.z * 0.38) * 0.56;
        if (lastSide !== dir) {
          trailX = follow;
          trailZ = lateral;
          trailSpeed = trailLateral = 0;
        } else {
          // Exact critically damped update. The camera eases through cuts without chasing the dribble.
          const omega = reduced ? 6 : 9.5,
            decay = Math.exp(-omega * dt);
          const ax = trailX - follow,
            az = trailZ - lateral;
          const sx = trailSpeed + omega * ax,
            sz = trailLateral + omega * az;
          trailX = follow + (ax + sx * dt) * decay;
          trailZ = lateral + (az + sz * dt) * decay;
          trailSpeed = (trailSpeed - omega * sx * dt) * decay;
          trailLateral = (trailLateral - omega * sz * dt) * decay;
        }
        // Keep the controlled defender in the frame when the ball outruns them.
        const pivot = Math.min(trailX, p.x * dir + 7);
        camera.position.set(
          (pivot - 30 + zoom * 2 - spread) * dir,
          21.8 + spread - zoom,
          trailZ * 1.32
        );
        camera.lookAt((pivot + 8 + spread * 0.33) * dir, 3.18, trailZ * 0.59);
        lastSide = dir;
      } else {
        camera.position.set(
          camX * 0.76,
          32 + spread - zoom * 1.2,
          51 + camZ + spread
        );
        camera.lookAt(camX, 2, camZ);
        lastSide = 0;
      }
      camera.updateMatrixWorld();
      if ((!reduced && game.time - lastWave > 1 / 30) || game.time < lastWave) {
        baskets.wave(
          game.time,
          game.dead && game.attacking === (home.id === teams[0]!.id)
        );
        lastWave = game.time;
      }
      baskets.animate(shotText(game.shotClock), game.dead, right, game.ball.y);
      for (const update of athletes) update(game, dt);
      const target = game.players[game.passTarget];
      targetMarker.visible =
        !!target && !game.icons && !game.charge && !game.flight && !game.dead;
      if (target) targetMarker.position.set(target.x, 0.07, target.z);
      ball.position.set(game.ball.x, game.ball.y, game.ball.z);
      ball.rotation.z -= dt * (game.flight ? 11 : 3);
      shadow.position.set(game.ball.x, 0.046, game.ball.z);
      ring.position.set(p.x, 0.056, p.z);
      edge.position.set(p.x, 0.04, p.z);
      labels.forEach((label, i) => {
        label.visible = game.selected === i;
        label.position.set(
          p.x - (trailing ? dir * 3.25 : 0),
          0.6,
          p.z + (trailing ? 0 : 3.25)
        );
        const scale = camera.position.distanceTo(label.position) * 0.09;
        label.scale.set(scale, scale / 4.8, 1);
      });
      if (game.icons) updateIcons(style);
      icons.forEach((sprite, i) => {
        sprite.visible = game.icons && i !== game.selected;
        if (!sprite.visible) return;
        const q = game.players[i]!;
        sprite.position.set(q.x, 8.15, q.z);
        const scale = camera.position.distanceTo(sprite.position) * 0.038;
        sprite.scale.set(scale, scale, 1);
      });
      meter.visible = game.charge > 0;
      meter.position.set(
        p.x + (trailing ? 0 : 2.25),
        2,
        p.z + (trailing ? dir * 2.25 : 0)
      );
      meter.quaternion.copy(camera.quaternion);
      cursor.position.y = 5 * Math.min(1, game.charge);
      renderer.render(scene, camera);
    },
    dispose() {
      const mats = new Set<T.Material>(),
        geo = new Set<T.BufferGeometry>();
      scene.traverse((o) => {
        if (
          o instanceof T.Mesh ||
          o instanceof T.Line ||
          o instanceof T.Sprite
        ) {
          geo.add(o.geometry);
          if (Array.isArray(o.material))
            o.material.forEach((m: T.Material) => mats.add(m));
          else mats.add(o.material);
        }
        if (o instanceof T.InstancedMesh) o.dispose();
      });
      for (const m of mats) {
        if ("map" in m && m.map instanceof T.Texture) m.map.dispose();
        m.dispose();
      }
      for (const g of geo) g.dispose();
      key.shadow.dispose();
      renderer.dispose();
    }
  };
}
