export type PrestigeTier =
  | "Blue Blood"
  | "National Power"
  | "Power Contender"
  | "Tournament Regular"
  | "Mid-Major Power"
  | "Established"
  | "Regional"
  | "Developing"
  | "Rebuild";

export type PrestigeMomentumLabel =
  "Surging" | "Rising" | "Steady" | "Cooling" | "Sliding";

export interface PrestigeSummaryData {
  momentumLabel?: PrestigeMomentumLabel | undefined;
  momentumSigned?: string | undefined;
  score: number;
  stars: number;
  starsLabel: string;
  summary: string;
  tier: PrestigeTier;
}

function clampRawPrestige(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1_000, raw));
}

export function prestigeScore(raw: number): number {
  return Math.round(clampRawPrestige(raw) / 10);
}

export function prestigeStars(raw: number): number {
  const clamped = clampRawPrestige(raw);
  if (clamped >= 900) return 5.0;
  if (clamped >= 800) return 4.5;
  if (clamped >= 700) return 4.0;
  if (clamped >= 600) return 3.5;
  if (clamped >= 500) return 3.0;
  if (clamped >= 400) return 2.5;
  if (clamped >= 300) return 2.0;
  if (clamped >= 200) return 1.5;
  if (clamped >= 100) return 1.0;
  return 0.5;
}

export function prestigeTier(raw: number): PrestigeTier {
  const clamped = clampRawPrestige(raw);
  if (clamped >= 900) return "Blue Blood";
  if (clamped >= 800) return "National Power";
  if (clamped >= 700) return "Power Contender";
  if (clamped >= 600) return "Tournament Regular";
  if (clamped >= 500) return "Mid-Major Power";
  if (clamped >= 400) return "Established";
  if (clamped >= 300) return "Regional";
  if (clamped >= 200) return "Developing";
  return "Rebuild";
}

export function prestigeMomentumLabel(momentum: number): PrestigeMomentumLabel {
  if (!Number.isFinite(momentum)) return "Steady";
  if (momentum >= 120) return "Surging";
  if (momentum >= 30) return "Rising";
  if (momentum > -30) return "Steady";
  if (momentum > -120) return "Cooling";
  return "Sliding";
}

export function formatPrestigeStars(raw: number): string {
  return `${prestigeStars(raw).toFixed(1)}★`;
}

export function formatPrestigeSummary(raw: number): string {
  return `${formatPrestigeStars(raw)} · ${prestigeTier(raw)}`;
}

export function formatSignedMomentum(momentum: number): string {
  const rounded = Number.isFinite(momentum) ? Math.round(momentum) : 0;
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

export function prestigeSummary(
  raw: number,
  momentum?: number
): PrestigeSummaryData {
  const stars = prestigeStars(raw);
  const starsLabel = `${stars.toFixed(1)}★`;
  const tier = prestigeTier(raw);
  return {
    momentumLabel:
      momentum === undefined ? undefined : prestigeMomentumLabel(momentum),
    momentumSigned:
      momentum === undefined ? undefined : formatSignedMomentum(momentum),
    score: prestigeScore(raw),
    stars,
    starsLabel,
    summary: `${starsLabel} · ${tier}`,
    tier
  };
}

export function prestigeRecruitingGuidance(
  raw: number,
  momentum?: number
): string {
  const tier = prestigeTier(raw);
  const trend =
    momentum === undefined ? undefined : prestigeMomentumLabel(momentum);
  const trendNote =
    trend === "Surging" || trend === "Rising"
      ? ` Recent momentum is ${trend.toLowerCase()}, giving your staff extra traction with top targets.`
      : trend === "Cooling" || trend === "Sliding"
        ? ` Recent momentum is ${trend.toLowerCase()}, so a strong regular season and tournament run will help steady recruiting pull.`
        : "";
  return `As a ${tier} program, beating win expectations and advancing deep in the postseason raises your prestige, strengthening national recruiting pull and donor confidence; falling short erodes it.${trendNote}`;
}
