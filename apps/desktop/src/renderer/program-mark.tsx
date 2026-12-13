import { memo, useEffect, useState } from "react";

import {
  DIVISION_ONE,
  PROGRAM_MARK_CATALOG,
  type ProgramMarkCatalogEntry
} from "./generated/program-mark-catalog.js";

const PROGRAM_ID_PATTERN = /^prg_[a-z0-9]{8,32}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const catalogByDisplayName = new Map(
  Object.values(PROGRAM_MARK_CATALOG).map((entry) => [
    normalizeDisplayName(entry.displayName),
    entry
  ])
);

export interface ProgramMarkProps {
  className?: string | undefined;
  decorative?: boolean | undefined;
  displayName: string;
  monogram?: string | undefined;
  programId?: string | undefined;
}

function normalizeDisplayName(value: string): string {
  return value.trim().replaceAll(/\s+/g, " ").toLocaleLowerCase("en-US");
}

export function programMonogram(
  displayName: string,
  supplied?: string
): string {
  const safeSupplied = supplied?.trim().toUpperCase();
  if (safeSupplied !== undefined && /^[A-Z0-9]{1,3}$/.test(safeSupplied)) {
    return safeSupplied;
  }
  const initials = displayName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return /^[A-Z0-9]{1,3}$/.test(initials) ? initials : "CB";
}

export function resolveProgramMark(
  programId: string | undefined,
  displayName: string
): ProgramMarkCatalogEntry | undefined {
  const normalizedName = normalizeDisplayName(displayName);
  if (
    programId !== undefined &&
    PROGRAM_ID_PATTERN.test(programId) &&
    Object.hasOwn(PROGRAM_MARK_CATALOG, programId)
  ) {
    const byId = PROGRAM_MARK_CATALOG[programId];
    if (
      byId !== undefined &&
      normalizeDisplayName(byId.displayName) === normalizedName
    ) {
      return byId;
    }
  }
  return catalogByDisplayName.get(normalizedName);
}

export function programMarkAssetUrl(
  programId: string | undefined,
  displayName: string
): string | undefined {
  if (programId && divisionOneSchool(programId, displayName)) {
    return `${import.meta.env.BASE_URL}division-one/${Number(programId.slice(4))}.png`;
  }
  const entry = resolveProgramMark(programId, displayName);
  if (entry === undefined || !DIGEST_PATTERN.test(entry.digest)) {
    return undefined;
  }
  return `${import.meta.env.BASE_URL}program-marks/${entry.digest}.svg`;
}

export function divisionOneSchool(
  programId: string | undefined,
  displayName: string
) {
  if (!programId || !Object.hasOwn(DIVISION_ONE, programId)) return undefined;
  const school = DIVISION_ONE[programId];
  if (!school || (school[0] !== displayName && school[1] !== displayName))
    return undefined;
  const [, , abbreviation, backgroundColor, color, coach] = school;
  return { abbreviation, backgroundColor, color, coach };
}

export const ProgramMark = memo(function ProgramMark({
  className,
  decorative = false,
  displayName,
  monogram,
  programId
}: ProgramMarkProps): React.JSX.Element {
  const source = programMarkAssetUrl(programId, displayName);
  const catalogEntry = resolveProgramMark(programId, displayName);
  const school = divisionOneSchool(programId, displayName);
  const fallback =
    school?.abbreviation ??
    programMonogram(displayName, catalogEntry?.monogram ?? monogram);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [displayName, programId, source]);

  const showImage = source !== undefined && !failed;
  return (
    <span
      className={`team-mark${className === undefined ? "" : ` ${className}`}`}
      data-school-logo={school && showImage ? "true" : undefined}
      data-program-mark-status={showImage ? "asset" : "monogram"}
    >
      {showImage ? (
        <img
          alt={decorative ? "" : `${displayName} program mark`}
          aria-hidden={decorative || undefined}
          decoding="async"
          draggable={false}
          loading="lazy"
          onError={() => setFailed(true)}
          src={source}
        />
      ) : (
        <span
          aria-hidden={decorative || undefined}
          aria-label={decorative ? undefined : `${displayName} monogram`}
          className="team-mark__fallback"
          style={
            school
              ? {
                  backgroundColor: school.backgroundColor,
                  color: school.color,
                  border: "none",
                  fontSize:
                    (school.abbreviation?.length ?? 0) > 3 ? "0.65em" : "0.8em"
                }
              : undefined
          }
          role={decorative ? undefined : "img"}
        >
          {fallback}
        </span>
      )}
    </span>
  );
});

// Ordered by the stable conference IDs in the Division I roster snapshot.
const leagueNames = [
  "A10",
  "ACC",
  "ASUN",
  "America East",
  "American",
  "Big 12",
  "Big East",
  "Big Sky",
  "Big South",
  "Big Ten",
  "Big West",
  "CAA",
  "CUSA",
  "Horizon",
  "Ivy",
  "MAAC",
  "MAC",
  "MEAC",
  "MVC",
  "Mountain West",
  "NEC",
  "OVC",
  "Pac-12",
  "Patriot",
  "SEC",
  "SWAC",
  "SoCon",
  "Southland",
  "Summit",
  "Sun Belt",
  "UAC",
  "WCC"
] as const;

export const ConferenceMark = memo(function ConferenceMark({
  conferenceId,
  name
}: {
  conferenceId: string;
  name: string;
}): React.JSX.Element | null {
  const src = conferenceMarkAssetUrl(conferenceId, name);
  if (!src) return null;
  return (
    <img
      className="conference-logo"
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
      loading="lazy"
      src={src}
    />
  );
});

export function conferenceMarkAssetUrl(conferenceId: string, name: string) {
  const league = leagueNames[Number(conferenceId.slice(-4)) - 1];
  if (!/^cnf_2026[0-9]{4}$/.test(conferenceId) || !league || league !== name)
    return undefined;
  return `${import.meta.env.BASE_URL}division-one/${league.toLowerCase().replaceAll(" ", "-")}.png`;
}
