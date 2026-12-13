import { safeAssetPathSchema } from "./schemas.js";

export const PROGRAM_MARK_SYSTEM_VERSION = "initials-roundel-v1" as const;
export const PROGRAM_MARK_VIEW_BOX = "0 0 128 128" as const;
export const PROGRAM_MARK_MINIMUM_DISPLAY_PX = 24 as const;

export const PROGRAM_MARK_FAMILIES = ["initials-roundel"] as const;

export type ProgramMarkFamily = (typeof PROGRAM_MARK_FAMILIES)[number];

export interface ProgramMarkIdentity {
  programId: string;
  locationName: string;
  codeMark: string;
  primaryColor: string;
  secondaryColor: string;
  assetPath: string;
}

export interface ProgramMarkValidation {
  family: ProgramMarkFamily;
  elementCount: number;
  colors: string[];
  minimumStrokeWidth: number | null;
  minimumFontSize: number | null;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function colorChannelToLinear(component: number): number {
  const channel = component / 255;
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(left: string, right: string): number {
  const luminance = (color: string): number => {
    const red = Number.parseInt(color.slice(1, 3), 16);
    const green = Number.parseInt(color.slice(3, 5), 16);
    const blue = Number.parseInt(color.slice(5, 7), 16);
    return (
      0.2126 * colorChannelToLinear(red) +
      0.7152 * colorChannelToLinear(green) +
      0.0722 * colorChannelToLinear(blue)
    );
  };
  const [brighter, darker] = [luminance(left), luminance(right)].sort(
    (leftValue, rightValue) => rightValue - leftValue
  );
  return (brighter! + 0.05) / (darker! + 0.05);
}

export function selectProgramMarkFamily(
  _identity: ProgramMarkIdentity
): ProgramMarkFamily {
  return "initials-roundel";
}

function familyGeometry(
  codeMark: string,
  primary: string,
  secondary: string
): string[] {
  const mark = xmlEscape(codeMark);
  return [
    `  <circle cx="64" cy="64" r="55" fill="${primary}" stroke="${secondary}" stroke-width="6"/>`,
    `  <circle cx="64" cy="64" r="44" fill="${primary}" stroke="${secondary}" stroke-width="4"/>`,
    `  <text x="64" y="78" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-size="40" font-weight="900" fill="${secondary}">${mark}</text>`
  ];
}

export function generateProgramMarkSvg(identity: ProgramMarkIdentity): string {
  const family = selectProgramMarkFamily(identity);
  const slug = identity.assetPath
    .split("/")
    .at(-1)!
    .replace(/\.svg$/, "");
  const titleId = `title-${slug}`;
  const descriptionId = `desc-${slug}`;
  const rootId = `mark-${slug}`;
  const title = xmlEscape(`${identity.locationName} collegiate program mark`);
  const description = xmlEscape(
    `The ${identity.codeMark} initials inside a circular program roundel in the program's primary and secondary colors.`
  );
  const svg = [
    `<svg id="${rootId}" xmlns="http://www.w3.org/2000/svg" viewBox="${PROGRAM_MARK_VIEW_BOX}" role="img" aria-labelledby="${titleId} ${descriptionId}" data-mark-family="${family}" data-min-display-size="${PROGRAM_MARK_MINIMUM_DISPLAY_PX}">`,
    `  <title id="${titleId}">${title}</title>`,
    `  <desc id="${descriptionId}">${description}</desc>`,
    ...familyGeometry(
      identity.codeMark,
      identity.primaryColor,
      identity.secondaryColor
    ),
    "</svg>",
    ""
  ].join("\n");
  validateProgramMarkSvg(identity, svg);
  return svg;
}

function parseNumericAttributes(svg: string, attribute: string): number[] {
  return [
    ...svg.matchAll(new RegExp(`${attribute}="([0-9]+(?:\\.[0-9]+)?)"`, "g"))
  ].map((match) => Number(match[1]));
}

export function validateProgramMarkSvg(
  identity: ProgramMarkIdentity,
  svg: string
): ProgramMarkValidation {
  safeAssetPathSchema.parse(identity.assetPath);
  if (
    !identity.assetPath.startsWith("assets/logos/") ||
    !identity.assetPath.endsWith(".svg")
  ) {
    throw new Error("Program marks must use a safe assets/logos/*.svg path");
  }
  if (!/^#[0-9A-F]{6}$/.test(identity.primaryColor)) {
    throw new Error("Primary program color must be uppercase six-digit hex");
  }
  if (!/^#[0-9A-F]{6}$/.test(identity.secondaryColor)) {
    throw new Error("Secondary program color must be uppercase six-digit hex");
  }
  if (identity.primaryColor === identity.secondaryColor) {
    throw new Error("Program mark colors must be distinct");
  }
  if (
    contrastRatio(identity.primaryColor, identity.secondaryColor) < 4.5 ||
    contrastRatio(identity.primaryColor, "#FFFFFF") < 4.5 ||
    contrastRatio(identity.secondaryColor, "#050B12") < 4.5
  ) {
    throw new Error(
      "Program mark colors must separate from each other and from light/dark surfaces"
    );
  }
  if (!/^[A-Z]{2}$/.test(identity.codeMark)) {
    throw new Error("Program mark code must contain exactly two ASCII letters");
  }
  if (Buffer.byteLength(svg, "utf8") > 16 * 1024) {
    throw new Error("Program mark exceeds the 16 KiB production limit");
  }
  if (!svg.startsWith("<svg ") || !svg.endsWith("</svg>\n")) {
    throw new Error("Program mark must be one complete SVG document");
  }
  if (
    !svg.includes('xmlns="http://www.w3.org/2000/svg"') ||
    !svg.includes(`viewBox="${PROGRAM_MARK_VIEW_BOX}"`) ||
    !svg.includes('role="img"')
  ) {
    throw new Error(
      "Program mark is missing its namespace, viewBox, or image role"
    );
  }

  const forbidden =
    /<!doctype|<!entity|<\?xml|<script|<style|<image|<foreignObject|<iframe|<object|<embed|<use|<a\b|\b(?:href|xlink:href|src|style)\s*=|\son[a-z]+\s*=|javascript:|data:|https?:|(?:^|["'\s])\/\/|url\s*\(/i;
  const svgWithoutNamespace = svg.replace(
    'xmlns="http://www.w3.org/2000/svg"',
    ""
  );
  if (forbidden.test(svgWithoutNamespace)) {
    throw new Error(
      "Program mark contains executable, embedded, or external content"
    );
  }

  const allowedElements = new Set([
    "svg",
    "title",
    "desc",
    "circle",
    "rect",
    "path",
    "polygon",
    "text"
  ]);
  const elementNames = [...svg.matchAll(/<\/?([A-Za-z][A-Za-z0-9:-]*)\b/g)].map(
    (match) => match[1]!
  );
  const unknownElement = elementNames.find(
    (element) => !allowedElements.has(element)
  );
  if (unknownElement !== undefined) {
    throw new Error(
      `Program mark contains unsupported <${unknownElement}> geometry`
    );
  }

  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]!);
  if (ids.length !== new Set(ids).size) {
    throw new Error("Program mark contains duplicate XML IDs");
  }
  const labelledBy = svg.match(/\baria-labelledby="([^"]+)"/)?.[1]?.split(" ");
  if (labelledBy?.length !== 2 || !labelledBy.every((id) => ids.includes(id))) {
    throw new Error(
      "Program mark title and description are not correctly linked"
    );
  }
  const title = svg.match(/<title\b[^>]*>([^<]+)<\/title>/)?.[1]?.trim();
  const description = svg.match(/<desc\b[^>]*>([^<]+)<\/desc>/)?.[1]?.trim();
  if (
    title === undefined ||
    description === undefined ||
    title.length < 8 ||
    description.length < 24 ||
    /place(?:holder)|temporary|sample/i.test(`${title} ${description}`)
  ) {
    throw new Error(
      "Program mark needs meaningful production title and description"
    );
  }

  const familyValue = svg.match(/\bdata-mark-family="([^"]+)"/)?.[1];
  if (
    familyValue === undefined ||
    !PROGRAM_MARK_FAMILIES.includes(familyValue as ProgramMarkFamily)
  ) {
    throw new Error("Program mark declares an unknown geometry family");
  }
  const family = familyValue as ProgramMarkFamily;
  if (family !== selectProgramMarkFamily(identity)) {
    throw new Error(
      "Program mark family does not match its stable identity key"
    );
  }
  if (
    svg.match(/\bdata-min-display-size="([^"]+)"/)?.[1] !==
    String(PROGRAM_MARK_MINIMUM_DISPLAY_PX)
  ) {
    throw new Error(
      "Program mark is missing its minimum display-size contract"
    );
  }

  const colors = [
    ...new Set(
      [...svg.matchAll(/\b(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].map((match) =>
        match[1]!.toUpperCase()
      )
    )
  ].sort();
  const allowedColors = [identity.primaryColor, identity.secondaryColor].sort();
  if (
    colors.length !== 2 ||
    colors.some((color, index) => color !== allowedColors[index])
  ) {
    throw new Error(
      "Program mark must use exactly its two declared program colors"
    );
  }

  const strokeWidths = parseNumericAttributes(svg, "stroke-width");
  const fontSizes = parseNumericAttributes(svg, "font-size");
  const minimumStrokeWidth =
    strokeWidths.length === 0 ? null : Math.min(...strokeWidths);
  const minimumFontSize =
    fontSizes.length === 0 ? null : Math.min(...fontSizes);
  if (minimumStrokeWidth !== null && minimumStrokeWidth < 4) {
    throw new Error("Program mark strokes are too fine for small-size use");
  }
  if (minimumFontSize !== null && minimumFontSize < 32) {
    throw new Error("Program mark lettering is too small for the 128px grid");
  }
  const elementCount = elementNames.filter(
    (element) => element !== "svg" && element !== "title" && element !== "desc"
  ).length;
  if (elementCount < 3 || elementCount > 14) {
    throw new Error("Program mark geometry is too sparse or too complex");
  }

  return {
    family,
    elementCount,
    colors,
    minimumStrokeWidth,
    minimumFontSize
  };
}
