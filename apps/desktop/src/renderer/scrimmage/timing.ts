// NCAA men's rules 2-11 and 5. Simulation times are seconds, including
// fractional frames. Round only for the displays and remove float drift.
export type HalfMinutes = 10 | 20;
export const countdown = (time: number, dt: number) =>
  time - dt < 1e-7 ? 0 : time - dt;
export function clockText(time: number) {
  const tenths = Math.ceil(time * 10 - 1e-6);
  if (tenths < 600) return (tenths / 10).toFixed(1);
  const seconds = Math.ceil(tenths / 10);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
export function shotText(time: number | null) {
  if (time === null) return "";
  const tenths = Math.ceil(time * 10 - 1e-6);
  return tenths < 50
    ? (tenths / 10).toFixed(1)
    : String(Math.ceil(tenths / 10));
}
export function periodText(period: number) {
  return period === 1
    ? "1st"
    : period === 2
      ? "2nd"
      : period === 3
        ? "OT"
        : period - 2 + "OT";
}
