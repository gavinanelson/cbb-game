export function seasonWeekStart(day: number): number {
  return Math.floor(day / 7) * 7;
}

export function slateDate(day: number, year: number, showYear = false): string {
  // Later seasons reuse the 2026 schedule offsets.
  const date = new Date(Date.UTC(year, 10, 1 + day - 160));
  const label = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC"
  });
  return showYear ? label + " · " + date.getUTCFullYear() : label;
}
