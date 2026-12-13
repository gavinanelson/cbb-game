// Decide the axis once. A scroll that wanders sideways must never edit a player.
export function minuteDrag(
  start: { x: number; y: number; width: number; minutes: number },
  pointer: { clientX: number; clientY: number },
  max: number,
  dragging: boolean
) {
  const dx = pointer.clientX - start.x;
  const dy = pointer.clientY - start.y;
  if (!dragging) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return "tap";
    if (Math.abs(dy) >= Math.abs(dx)) return "scroll";
  }
  // Relative motion keeps the target under control even when grabbing the name
  // far from the end of the fill. One row width spans the player's full range.
  const target = start.minutes + Math.round((dx * max) / start.width);
  return Math.max(0, Math.min(max, target));
}
