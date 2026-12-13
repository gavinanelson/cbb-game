import type { CSSProperties, ReactNode } from "react";

export type RatingValue = number | string;

interface RatingVisual {
  color: string;
  descriptor: string;
  score?: number;
  tier:
    "elite" | "excellent" | "good" | "average" | "poor" | "weak" | "unknown";
}

/*
 * Calibrated against SidelineSim's official Steam recruiting screenshots.
 * Their rating language is a high-chroma foreground value on a neutral surface:
 * red through orange and yellow to vivid green, with the top band capped green.
 */
const ratingStops = [
  { at: 0, color: [255, 31, 31] },
  { at: 50, color: [255, 31, 31] },
  { at: 54, color: [255, 64, 0] },
  { at: 59, color: [255, 104, 0] },
  { at: 62, color: [244, 123, 0] },
  { at: 66, color: [231, 147, 0] },
  { at: 70, color: [213, 168, 0] },
  { at: 72, color: [198, 181, 0] },
  { at: 77, color: [172, 205, 0] },
  { at: 80, color: [152, 216, 0] },
  { at: 85, color: [108, 239, 0] },
  { at: 90, color: [36, 250, 0] },
  { at: 92, color: [0, 255, 0] },
  { at: 100, color: [0, 255, 0] }
] as const;

export function numericRating(value: RatingValue): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? Math.min(100, Math.max(0, value))
      : undefined;
  }
  const numbers = value.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (
    numbers.length === 0 ||
    numbers.some((number) => !Number.isFinite(number))
  ) {
    return undefined;
  }
  const average =
    numbers.reduce((total, number) => total + number, 0) / numbers.length;
  return Math.min(100, Math.max(0, average));
}

function channelColor(score: number): string {
  const upperIndex = ratingStops.findIndex((stop) => score <= stop.at);
  if (upperIndex <= 0) {
    const [red, green, blue] = ratingStops[0].color;
    return `rgb(${red} ${green} ${blue})`;
  }
  const lower = ratingStops[upperIndex - 1]!;
  const upper = ratingStops[upperIndex]!;
  const distance = upper.at - lower.at;
  const progress = distance === 0 ? 0 : (score - lower.at) / distance;
  const channels = lower.color.map((channel, index) =>
    Math.round(channel + (upper.color[index]! - channel) * progress)
  );
  return `rgb(${channels[0]} ${channels[1]} ${channels[2]})`;
}

export function ratingVisual(value: RatingValue): RatingVisual {
  const score = numericRating(value);
  if (score === undefined) {
    return {
      color: "rgb(132 147 162)",
      descriptor: "Not evaluated",
      tier: "unknown"
    };
  }
  if (score >= 90) {
    return {
      color: channelColor(score),
      descriptor: "Elite",
      score,
      tier: "elite"
    };
  }
  if (score >= 80) {
    return {
      color: channelColor(score),
      descriptor: "Excellent",
      score,
      tier: "excellent"
    };
  }
  if (score >= 70) {
    return {
      color: channelColor(score),
      descriptor: "Good",
      score,
      tier: "good"
    };
  }
  if (score >= 60) {
    return {
      color: channelColor(score),
      descriptor: "Average",
      score,
      tier: "average"
    };
  }
  if (score >= 50) {
    return {
      color: channelColor(score),
      descriptor: "Below average",
      score,
      tier: "poor"
    };
  }
  return {
    color: channelColor(score),
    descriptor: "Weak",
    score,
    tier: "weak"
  };
}

function ratingStyle(value: RatingValue): CSSProperties {
  const visual = ratingVisual(value);
  return {
    "--rating-color": visual.color
  } as CSSProperties;
}

export function RatingBadge({
  label = "OVR",
  value
}: {
  label?: string;
  value: RatingValue;
}): React.JSX.Element {
  const visual = ratingVisual(value);
  return (
    <span
      aria-label={`${label} ${value}, ${visual.descriptor}`}
      className="rating-badge"
      data-rating-tier={visual.tier}
      style={ratingStyle(value)}
      title={`${visual.descriptor} · ${label} ${value}`}
    >
      <strong>{value}</strong>
      <small>{label}</small>
    </span>
  );
}

export function RatingBar({
  label,
  value
}: {
  label: string;
  value: RatingValue;
}): React.JSX.Element {
  const visual = ratingVisual(value);
  return (
    <div
      aria-label={`${label}: ${value}, ${visual.descriptor}`}
      className="rating-bar"
      data-rating-tier={visual.tier}
      style={ratingStyle(value)}
    >
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function PlusMinus({ value }: { value: number }) {
  if (value > 0) return <span className="plus-minus-positive">+{value}</span>;
  if (value < 0) return <span className="plus-minus-negative">{value}</span>;
  return <span>0</span>;
}

export function StatValue({
  context,
  label,
  value
}: {
  context?: ReactNode;
  label: string;
  value: ReactNode;
}): React.JSX.Element {
  return (
    <span className="stat-value">
      <small>{label}</small>
      <strong>{value}</strong>
      {context === undefined ? null : <span>{context}</span>}
    </span>
  );
}
