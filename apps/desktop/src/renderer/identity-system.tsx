import {
  resolveCharacterAppearance,
  type CharacterAppearance,
  type FaceShape,
  type FacialHair,
  type HairStyle
} from "./character-appearance.js";
import type { CSSProperties } from "react";

import { RatingBadge } from "./data-grammar.js";

export type { CharacterAppearance } from "./character-appearance.js";

export type CharacterRole = "coach" | "player" | "prospect";
export type CharacterSize =
  | "micro"
  | "row"
  | "card"
  | "profile"
  | "hero"
  // Compatibility aliases for existing surfaces. New compositions should use
  // the semantic names above.
  | "xs"
  | "sm"
  | "md"
  | "lg";

export interface CharacterColors {
  primary: string;
  secondary: string;
}

export type PlayerIdentityVariant = "row" | "card" | "profile" | "hero";

export interface PlayerIdentityProps {
  appearance?: CharacterAppearance | undefined;
  badge?: string | undefined;
  className?: string | undefined;
  classYear?: string | undefined;
  colors?: CharacterColors | undefined;
  detail?: string | undefined;
  identityKey?: string | undefined;
  name: string;
  overall?: number | string | undefined;
  position?: string | undefined;
  role?: CharacterRole | undefined;
  status?: string | undefined;
  variant?: PlayerIdentityVariant | undefined;
}

export interface CoachIdentityProps {
  badge?: string | undefined;
  className?: string | undefined;
  colors?: CharacterColors | undefined;
  detail?: string | undefined;
  identityKey?: string | undefined;
  roleLabel: string;
  status?: string | undefined;
  variant?: "row" | "credential" | undefined;
}

function facePath(faceShape: FaceShape): string {
  switch (faceShape) {
    case 2:
      return "M27 31C27 19 36 14 48 14s21 5 21 17v19c0 15-9 26-21 26S27 65 27 50Z";
    case 3:
      return "M26 31C26 20 35 15 48 15s22 5 22 16l-3 25c-2 13-10 21-19 21s-17-8-19-21Z";
    case 4:
      return "M29 29C31 18 39 14 48 14s17 4 19 15l1 22c0 15-8 25-20 25S28 66 28 51Z";
    default:
      return "M27 30C27 19 36 14 48 14s21 5 21 16v21c0 14-9 25-21 25S27 65 27 51Z";
  }
}

function Hair({ style }: { style: HairStyle }): React.JSX.Element | null {
  switch (style) {
    case 2:
      return (
        <g className="character-avatar__hair">
          <circle cx="30" cy="24" r="8" />
          <circle cx="37" cy="18" r="9" />
          <circle cx="47" cy="16" r="9" />
          <circle cx="57" cy="18" r="9" />
          <circle cx="66" cy="24" r="8" />
          <path d="M27 26c3 5 7 7 11 4 5 4 10 3 13-1 5 4 10 2 17-3l-2-10-14-7-16 3Z" />
        </g>
      );
    case 3:
      return (
        <g className="character-avatar__hair">
          <path d="M27 31V17c0-9 7-13 21-13s21 4 21 13v14l-7-5-2-12H36l-2 12Z" />
          <path
            className="character-avatar__hair-detail"
            d="M36 10h24M35 15h26M34 20h28"
          />
        </g>
      );
    case 4:
      return (
        <g className="character-avatar__hair">
          <path d="M27 31c0-14 8-21 21-21 11 0 19 6 21 17-7-5-12-6-17-6-8 0-13 4-18 11Z" />
          <path
            className="character-avatar__hair-detail"
            d="M33 23c9-8 20-10 31-3M35 28c7-6 17-8 27-4"
          />
        </g>
      );
    case 5:
      return (
        <g className="character-avatar__hair">
          <path d="M27 29c1-13 9-20 21-20s20 7 21 20c-7-4-14-6-21-6s-14 2-21 6Z" />
          <path
            className="character-avatar__loc"
            d="M28 20l-3 24m9-28-3 20m10-23-3 17m11-19-1 23m9-19 2 15m4-13 3 21m1-15 4 23"
          />
        </g>
      );
    case 6:
      return (
        <path
          className="character-avatar__hair character-avatar__hair--close"
          d="M28 30c0-13 8-20 20-20s20 7 20 20l-5-5c-9-5-21-5-30 0Z"
        />
      );
    case 7:
      return (
        <g className="character-avatar__hair">
          <path d="M26 38Q18 35 21 27Q14 20 22 15Q20 8 30 9Q32 1 40 5Q46 0 53 4Q62 1 65 8Q76 8 74 16Q82 22 75 28Q77 35 69 38L65 26Q59 29 55 25Q47 30 40 26Q34 29 30 26Z" />
          <path
            className="character-avatar__hair-detail"
            d="M26 18q-1-5 5-5m6-2q1-4 6-3m8 2q4-4 8 1m4 2q5-1 6 4"
          />
        </g>
      );
    case 8:
      return (
        <g className="character-avatar__hair">
          <path d="M27 40C23 16 31 8 48 8S73 16 69 40L64 29L61 25H35L32 29Z" />
          <path
            className="character-avatar__hair-detail"
            d="M31 27Q33 14 43 10M37 23Q38 13 46 10M44 23L47 10M52 23L49 10M59 23Q58 13 50 10M65 27Q63 14 53 10"
          />
        </g>
      );
    case 9:
      return (
        <g className="character-avatar__hair">
          <path d="M28 38L23 21L26 22L23 12L32 15L31 9L41 11L48 5L51 9L64 5L62 10L73 12L69 35L64 24L52 30L54 24L39 31L42 25L32 28Z" />
          <path
            className="character-avatar__hair-detail"
            d="M33 20L47 14M41 21L61 12M55 20L64 15"
          />
        </g>
      );
    case 10:
      return (
        <g className="character-avatar__hair">
          <path d="M28 38Q21 29 29 17Q36 8 48 8T67 17Q75 29 68 38L63 27Q48 22 33 27Z" />
          <path
            className="character-avatar__hair-detail"
            d="M32 19Q48 8 64 19M30 24Q48 14 66 24"
          />
          <path className="character-avatar__headband" d="M27 30Q47 24 69 30" />
        </g>
      );
    default:
      return (
        <g className="character-avatar__hair">
          <path d="M27 31c0-14 8-22 21-22s21 8 21 22l-6-5c-3-8-8-10-15-10s-13 2-16 10Z" />
          <path
            className="character-avatar__hair-detail"
            d="M33 20c8-6 20-7 29 0"
          />
        </g>
      );
  }
}

function FacialHair({
  style
}: {
  style: FacialHair;
}): React.JSX.Element | null {
  switch (style) {
    case 1:
      return (
        <path
          className="character-avatar__facial-hair"
          d="M39 61c3-2 6-2 9 0 3-2 6-2 9 0-2 3-5 4-9 3-4 1-7 0-9-3Z"
        />
      );
    case 2:
      return (
        <path
          className="character-avatar__facial-hair"
          d="M42 63c4 2 8 2 12 0l-2 9c-3 3-5 3-8 0Z"
        />
      );
    case 3:
      return (
        <path
          className="character-avatar__facial-hair character-avatar__facial-hair--soft"
          d="M30 51c2 13 7 23 18 23s16-10 18-23c-1 18-6 27-18 28-12-1-17-10-18-28Z"
        />
      );
    case 4:
      return (
        <path
          className="character-avatar__facial-hair"
          d="M29 48c1 19 7 31 19 32 12-1 18-13 19-32l-7 15-5 10-7 4-8-4-5-10Z"
        />
      );
    default:
      return null;
  }
}

function Outfit({
  badge,
  role
}: {
  badge: string;
  role: CharacterRole;
}): React.JSX.Element {
  if (role === "coach") {
    return (
      <g>
        <path
          className="character-avatar__coach-shirt"
          d="m40 76 8 4 8-4 5 20H35Z"
        />
        <path
          className="character-avatar__coach-jacket"
          d="M9 96c2-14 12-20 31-22l8 22Zm78 0c-2-14-12-20-31-22l-8 22Z"
        />
        <path
          className="character-avatar__coach-lapel"
          d="m38 76 10 20m10-20L48 96"
        />
        <path
          className="character-avatar__tie"
          d="m45 80 3-3 3 3-1 4 3 12H43l3-12Z"
        />
      </g>
    );
  }

  return (
    <g>
      <path
        className="character-avatar__shoulders"
        d="M6 96c3-14 14-20 34-22h16c20 2 31 8 34 22Z"
      />
      <path
        className="character-avatar__jersey"
        d="m31 77 9-3c1 5 4 8 8 8s7-3 8-8l9 3 6 19H25Z"
      />
      <path
        className="character-avatar__jersey-trim"
        d="M38 75c1 7 4 10 10 10s9-3 10-10M31 77l-6 19m40-19 6 19"
      />
      <text className="character-avatar__badge" x="48" y="95">
        {badge}
      </text>
    </g>
  );
}

export function CharacterAvatar({
  appearance,
  baseline = true,
  badge,
  className,
  colors,
  identityKey,
  label,
  name,
  role = "player",
  size = "card"
}: {
  appearance?: CharacterAppearance | undefined;
  baseline?: boolean | undefined;
  badge?: string | undefined;
  className?: string | undefined;
  colors?: CharacterColors | undefined;
  identityKey?: string | undefined;
  label?: string | undefined;
  name: string;
  role?: CharacterRole;
  size?: CharacterSize;
}): React.JSX.Element {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  const identity = (badge ?? initials).slice(0, 3);
  const resolved = resolveCharacterAppearance(
    identityKey ?? name,
    role,
    appearance
  );
  const focused = resolved.expression === "focused";
  const classNames = [
    "character-avatar",
    `character-avatar--${role}`,
    `character-avatar--${size}`,
    className
  ]
    .filter(Boolean)
    .join(" ");
  const accessibility =
    label === undefined
      ? ({ "aria-hidden": true } as const)
      : ({ "aria-label": label, role: "img" } as const);
  const colorStyle =
    colors === undefined
      ? undefined
      : ({
          "--avatar-baseline": colors.primary,
          "--avatar-highlight": colors.secondary,
          "--avatar-main": colors.primary
        } as CSSProperties);
  return (
    <span
      {...accessibility}
      className={classNames}
      data-baseline={baseline}
      data-skin={resolved.skinTone}
      data-hair={resolved.hairColor}
      data-hair-style={resolved.hairStyle}
      data-face={resolved.faceShape}
      data-facial-hair={resolved.facialHair}
      data-accessory={resolved.accessory}
      style={colorStyle}
    >
      <svg focusable="false" viewBox="0 0 96 96">
        <path className="character-avatar__halo" d="M0 0h96v96H0z" />
        <Outfit badge={identity} role={role} />
        <path className="character-avatar__neck" d="M39 64h18v17H39z" />
        <ellipse
          className="character-avatar__ear"
          cx="27"
          cy="47"
          rx="5"
          ry="9"
        />
        <ellipse
          className="character-avatar__ear"
          cx="69"
          cy="47"
          rx="5"
          ry="9"
        />
        <path
          className="character-avatar__face"
          d={facePath(resolved.faceShape)}
        />
        <path
          fill="#270e07"
          opacity=".16"
          d="M65 28Q72 68 47 74Q33 70 30 58Q39 66 49 66Q62 63 65 28Z"
        />
        <path
          fill="#fff"
          opacity=".13"
          d="M31 35Q38 27 53 30L45 34Q36 33 31 39Z"
        />
        <Hair style={resolved.hairStyle} />
        <path
          className="character-avatar__brow"
          d={
            focused ? "M32 40l11 3m10 0 11-3" : "M32 42q5-3 11-1m10 0q6-2 11 1"
          }
        />
        <path
          fill="#fff4e7"
          d="M32 47Q38 42 44 47Q39 52 32 47M52 47Q58 42 64 47Q57 52 52 47"
        />
        <circle
          className="character-avatar__eye"
          cx={48 - resolved.eyeSpacing}
          cy="47"
          r="2.4"
        />
        <circle
          className="character-avatar__eye"
          cx={48 + resolved.eyeSpacing}
          cy="47"
          r="2.4"
        />
        <path className="character-avatar__nose" d="m48 48-2 8 5 1" />
        <path
          className="character-avatar__mouth"
          d={
            resolved.expression === "smile"
              ? "M39 62Q48 70 57 62"
              : focused
                ? "M41 64Q48 62 55 64"
                : "M41 63Q48 65 55 63"
          }
        />
        <FacialHair style={resolved.facialHair} />
        {resolved.accessory === 1 ? (
          <g className="character-avatar__glasses">
            <rect x="31" y="43" width="14" height="9" rx="3" />
            <rect x="51" y="43" width="14" height="9" rx="3" />
            <path d="M45 46h6m14 0 5-2m-39 2-5-2" />
          </g>
        ) : null}
        {resolved.accessory === 2 && resolved.hairStyle !== 10 ? (
          <path
            className="character-avatar__headband"
            d="M28 30c12-5 28-5 40 0"
          />
        ) : null}
        {resolved.accessory === 3 ? (
          <circle
            className="character-avatar__earring"
            cx="70"
            cy="53"
            r="1.8"
          />
        ) : null}
      </svg>
    </span>
  );
}

const playerIdentitySize: Record<PlayerIdentityVariant, CharacterSize> = {
  row: "row",
  card: "card",
  profile: "profile",
  hero: "hero"
};

/**
 * The shared player-information grammar used across roster, rotation,
 * recruiting, and profile surfaces:
 *
 * portrait → name → position/class metadata → rating/status.
 *
 * This component deliberately owns presentation only. Interactive parents
 * remain responsible for their button/link semantics.
 */
export function PlayerIdentity({
  appearance,
  badge,
  className,
  classYear,
  colors,
  detail,
  identityKey,
  name,
  overall,
  position,
  role = "player",
  status,
  variant = "row"
}: PlayerIdentityProps): React.JSX.Element {
  const metadata = detail ?? [position, classYear].filter(Boolean).join(" · ");
  const classNames = [
    "player-identity",
    `player-identity--${variant}`,
    className
  ]
    .filter(Boolean)
    .join(" ");
  const hasTrailing = overall !== undefined || status !== undefined;

  return (
    <span className={classNames}>
      <CharacterAvatar
        appearance={appearance}
        badge={badge}
        colors={colors}
        identityKey={identityKey}
        name={name}
        role={role}
        size={playerIdentitySize[variant]}
      />
      <span className="player-identity__copy">
        <strong>{name}</strong>
        {metadata.length > 0 ? <small>{metadata}</small> : null}
      </span>
      {hasTrailing ? (
        <span className="player-identity__trailing">
          {overall !== undefined ? (
            <span className="player-identity__rating">
              <RatingBadge value={overall} />
            </span>
          ) : null}
          {status !== undefined ? (
            <small className="player-identity__status">{status}</small>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

/**
 * A coach/program credential with the same deterministic portrait grammar as
 * player identities. The role and assignment copy must come from the caller;
 * this component never invents a coach name or biography.
 */
export function CoachIdentity({
  badge = "HC",
  className,
  colors,
  detail,
  identityKey,
  roleLabel,
  status,
  variant = "row"
}: CoachIdentityProps): React.JSX.Element {
  const classNames = ["coach-identity", `coach-identity--${variant}`, className]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={classNames}>
      <CharacterAvatar
        badge={badge}
        colors={colors}
        identityKey={identityKey}
        name={roleLabel}
        role="coach"
        size={variant === "credential" ? "card" : "micro"}
      />
      <span className="coach-identity__copy">
        <strong>{roleLabel}</strong>
        {detail === undefined ? null : <span>{detail}</span>}
        {status === undefined ? null : <small>{status}</small>}
      </span>
    </span>
  );
}

export function NavigationIcon({
  className,
  name
}: {
  className?: string | undefined;
  name: string;
}): React.JSX.Element {
  const shared = {
    "aria-hidden": true,
    className,
    fill: "none",
    focusable: false,
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.8,
    viewBox: "0 0 24 24"
  };

  switch (name) {
    case "week-dashboard":
      return (
        <svg {...shared}>
          <path d="M4 4h6v7H4zm10 0h6v4h-6zm0 8h6v8h-6zM4 15h6v5H4z" />
        </svg>
      );
    case "inbox-news":
      return (
        <svg {...shared}>
          <path d="M4 6h16v12H4zM4 13h4l2 3h4l2-3h4M7 9h7" />
        </svg>
      );
    case "recruiting":
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" />
          <path d="m15 9 5-5m-1 0h1v1" />
        </svg>
      );
    case "live-game":
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="9" />
          <path d="M5 8c4 1 7 5 7 13m7-5c-4-1-7-5-7-13M3 12h18" />
        </svg>
      );
    case "my-team":
    case "roster":
      return (
        <svg {...shared}>
          <path d="M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm8-1a3 3 0 1 0 0-6m4 14c0-4-3-6-7-6H6c-3 0-5 2-5 6m14-5c4 0 7 2 7 5" />
        </svg>
      );
    case "rotation":
      return (
        <svg {...shared}>
          <path d="M7 7h10l-2-2m2 2-2 2M17 17H7l2 2m-2-2 2-2M6 11v2m12-2v2" />
        </svg>
      );
    case "game-plan":
      return (
        <svg {...shared}>
          <path d="M6 3h12v18H6zM9 3V1m6 2V1M9 8h6m-6 4h6m-6 4h3" />
        </svg>
      );
    case "practice-development":
      return (
        <svg {...shared}>
          <path d="m4 17 5-5 4 3 7-9M16 6h4v4M5 4v5M2.5 6.5h5" />
        </svg>
      );
    case "schemes":
      return (
        <svg {...shared}>
          <circle cx="5" cy="5" r="2" />
          <circle cx="19" cy="5" r="2" />
          <circle cx="12" cy="19" r="2" />
          <path d="m7 6 4 11m6-11-4 11M7 5h10" />
        </svg>
      );
    case "staff":
      return (
        <svg {...shared}>
          <path d="M4 12V8a8 8 0 0 1 16 0v4M4 11H2v6h5v-6H4Zm16 0h2v6h-5v-6h3Zm0 6c0 3-3 4-6 4" />
        </svg>
      );
    case "nil-retention":
      return (
        <svg {...shared}>
          <path d="M12 20S4 15 4 9a4 4 0 0 1 7-3 4 4 0 0 1 7 3c0 6-8 11-8 11h2Zm0-11v6m-2-5h3c2 0 2 3 0 3h-3" />
        </svg>
      );
    case "program-overview":
      return (
        <svg {...shared}>
          <path d="m12 2 8 4v6c0 5-3 8-8 10-5-2-8-5-8-10V6l8-4Z" />
          <path d="M8 13h8M9 9h6m-5 8h4" />
        </svg>
      );
    case "facilities":
      return (
        <svg {...shared}>
          <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-5h6v5M8 10h2m4 0h2" />
        </svg>
      );
    case "finances-boosters":
      return (
        <svg {...shared}>
          <path d="M4 7h15a2 2 0 0 1 2 2v10H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13v3M16 12h5v4h-5a2 2 0 0 1 0-4Z" />
        </svg>
      );
    case "schedule":
      return (
        <svg {...shared}>
          <path d="M4 5h16v16H4zM8 2v6m8-6v6M4 10h16M8 14h2m4 0h2m-8 3h2" />
        </svg>
      );
    case "programs":
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9Z" />
        </svg>
      );
    case "scores":
      return (
        <svg {...shared}>
          <path d="M3 5h18v14H3zM8 9H6v6h2m8-6h2v6h-2m-4-7v8" />
        </svg>
      );
    case "standings":
      return (
        <svg {...shared}>
          <path d="M5 5h14M5 12h14M5 19h14M2 5h.01M2 12h.01M2 19h.01" />
        </svg>
      );
    case "rankings":
      return (
        <svg {...shared}>
          <path d="M8 4h8v3c0 4-2 7-4 7s-4-3-4-7V4Zm0 2H4v2c0 3 2 4 5 4m7-6h4v2c0 3-2 4-5 4m-3 2v4m-4 2h8" />
        </svg>
      );
    case "statistics":
      return (
        <svg {...shared}>
          <path d="M4 20V10h4v10m4 0V4h4v16m4 0V8h-4M2 20h20" />
        </svg>
      );
    case "national-tournament":
      return (
        <svg {...shared}>
          <path d="M4 3v5h5v4H4v9m16-18v5h-5v4h5v9M9 6h6m-6 12h6m-3-6v6" />
        </svg>
      );
    case "history":
      return (
        <svg {...shared}>
          <path d="M4 5v5h5M5 9a8 8 0 1 1 1 8m6-9v5l3 2" />
        </svg>
      );
    case "leaderboards":
      return (
        <svg {...shared}>
          <path d="M3 21h18M5 21v-7h4v7m2 0V6h4v15m2 0v-10h4v10" />
        </svg>
      );
    case "settings":
      return (
        <svg {...shared}>
          <circle cx="12" cy="12" r="3" />
          <path d="m19 13 2 1-2 4-2-1-2 2v2h-5v-2l-2-2-2 1-2-4 2-1v-3L4 9l2-4 2 1 2-2V2h5v2l2 2 2-1 2 4-2 1v3Z" />
        </svg>
      );
    default:
      return (
        <svg {...shared}>
          <path d="M4 4h16v16H4zM4 12h16M12 4v16" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
  }
}
