import type { Controls } from "./game.js";

export const keys = new Set([
  "KeyA",
  "KeyD",
  "KeyS",
  "KeyW",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyJ",
  "KeyK",
  "KeyL",
  "KeyI",
  "KeyQ",
  "KeyE",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "KeyF",
  "KeyH",
  "Escape",
  "KeyP",
  "Enter",
  "KeyR",
  "KeyC",
  "KeyT",
  "KeyV",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5"
]);
export function currentPad() {
  return (
    Array.from(navigator.getGamepads?.() ?? []).find(
      (p) => p?.connected && p.mapping === "standard"
    ) ?? undefined
  );
}
export function playstation(pad: Gamepad) {
  return /054c|sony|dualshock|dualsense|playstation/i.test(pad.id);
}
export function readControls(
  held: Set<string>,
  pad?: Pick<Gamepad, "axes" | "buttons">
): Controls {
  const key = (...names: string[]) => names.some((name) => held.has(name));
  const down = (i: number) =>
    !!pad?.buttons[i]?.pressed || (pad?.buttons[i]?.value ?? 0) > 0.42;
  const axis = (i: number) => pad?.axes[i] ?? 0;
  let x = Number(key("KeyD", "ArrowRight")) - Number(key("KeyA", "ArrowLeft"));
  let z = Number(key("KeyS", "ArrowDown")) - Number(key("KeyW", "ArrowUp"));
  if (!x && !z) {
    const magnitude = Math.hypot(axis(0), axis(1));
    const factor =
      magnitude > 0.16 ? Math.min(1, (magnitude - 0.16) / 0.84) / magnitude : 0;
    if (factor) {
      x = axis(0) * factor;
      z = axis(1) * factor;
    }
  }
  const length = Math.max(1, Math.hypot(x, z));
  const icons = key("KeyR") || down(5);
  return {
    x: x / length,
    z: z / length,
    icons,
    baseline: false,
    receiver: [0, 1, 2, 3, 6].findIndex(
      (n, i) => down(n) || key("Digit" + (i + 1))
    ),
    screen: key("KeyH") || down(4),
    stickUp: axis(3) < -0.62,
    stickDown: axis(3) > 0.63,
    sprint: key("ShiftLeft", "ShiftRight") || down(7),
    guard: key("KeyF") || down(6),
    pass: key("KeyJ") || down(0),
    bounce: key("KeyK") || down(1),
    lob: key("KeyI") || down(3),
    contest: key("KeyI") || down(3),
    shoot: key("Space", "KeyL") || down(2) || axis(3) > 0.63,
    cross: key("KeyQ")
      ? -1
      : key("KeyE")
        ? 1
        : Math.abs(axis(2)) > 0.64
          ? Math.sign(axis(2))
          : 0,
    pause: key("KeyP", "Escape") || down(9)
  };
}

// The baseline camera looks upcourt from behind the team with possession.
export function courtControls(
  input: Controls,
  trailing: boolean,
  attacking: boolean
): Controls {
  if (!trailing) return input;
  const forward = attacking ? 1 : -1;
  return {
    ...input,
    baseline: true,
    x: -input.z * forward,
    z: input.x * forward
  };
}
