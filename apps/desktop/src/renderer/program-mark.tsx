import { useEffect, useState } from "react";

import {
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
  const entry = resolveProgramMark(programId, displayName);
  if (entry === undefined || !DIGEST_PATTERN.test(entry.digest)) {
    return undefined;
  }
  return `${import.meta.env.BASE_URL}program-marks/${entry.digest}.svg`;
}

export function ProgramMark({
  className,
  decorative = false,
  displayName,
  monogram,
  programId
}: ProgramMarkProps): React.JSX.Element {
  const source = programMarkAssetUrl(programId, displayName);
  const catalogEntry = resolveProgramMark(programId, displayName);
  const fallback = programMonogram(
    displayName,
    catalogEntry?.monogram ?? monogram
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [displayName, programId, source]);

  const showImage = source !== undefined && !failed;
  return (
    <span
      className={`team-mark${className === undefined ? "" : ` ${className}`}`}
      data-program-mark-status={showImage ? "asset" : "monogram"}
    >
      {showImage ? (
        <img
          alt={decorative ? "" : `${displayName} program mark`}
          aria-hidden={decorative || undefined}
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          src={source}
        />
      ) : (
        <span
          aria-hidden={decorative || undefined}
          aria-label={decorative ? undefined : `${displayName} monogram`}
          className="team-mark__fallback"
          role={decorative ? undefined : "img"}
        >
          {fallback}
        </span>
      )}
    </span>
  );
}
