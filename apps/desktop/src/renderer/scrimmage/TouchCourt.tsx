import { useRef, type PointerEvent } from "react";

export interface TouchInput {
  x: number;
  z: number;
  keys: Set<string>;
  taps: Set<string>;
}

export function resetTouch(): TouchInput {
  return { x: 0, z: 0, keys: new Set(), taps: new Set() };
}

export function TouchCourt({
  input,
  attacking
}: {
  input: { current: TouchInput };
  attacking: boolean;
}) {
  const stick = useRef<number | null>(null);
  function move(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== stick.current) return;
    const pad = event.currentTarget;
    const rect = pad.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const z = event.clientY - rect.top - rect.height / 2;
    const radius = rect.width / 3;
    const distance = Math.hypot(x, z);
    const scale = distance < 6 ? 0 : 1 / Math.max(radius, distance);
    input.current.x = x * scale;
    input.current.z = z * scale;
    pad.style.setProperty("--dx", x * scale * radius + "px");
    pad.style.setProperty("--dy", z * scale * radius + "px");
  }
  return (
    <div className="touch-court">
      <div
        className="court-stick"
        aria-label="Move and aim"
        role="group"
        onPointerDown={(e) => {
          if (stick.current !== null) return;
          stick.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onLostPointerCapture={(e) => {
          if (stick.current !== e.pointerId) return;
          stick.current = null;
          input.current.x = 0;
          input.current.z = 0;
          e.currentTarget.style.removeProperty("--dx");
          e.currentTarget.style.removeProperty("--dy");
        }}
      />
      <div>
        {[
          ["ShiftLeft", "Sprint"],
          ["KeyI", attacking ? "Lob" : "Block"],
          ["KeyJ", attacking ? "Pass" : "Switch"],
          ["Space", attacking ? "Shoot" : "Steal"]
        ].map(([code, label]) => (
          <button
            key={code}
            type="button"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              input.current.keys.add(code!);
              input.current.taps.add(code!);
            }}
            onLostPointerCapture={() => input.current.keys.delete(code!)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
