import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(SCRIPT_DIRECTORY, "..");
const BRAND_ROOT = resolve(DESKTOP_ROOT, "assets/brand");
const SOURCE_ROOT = resolve(BRAND_ROOT, "source");
const PLATFORM_ROOT = resolve(BRAND_ROOT, "platform");
const PUBLIC_ROOT = resolve(DESKTOP_ROOT, "public/brand");
const EVIDENCE_ROOT = resolve(BRAND_ROOT, "evidence");
const MANIFEST_PATH = resolve(BRAND_ROOT, "brand-assets.json");

const GENERATOR_VERSION = 1;
const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ICNS_TYPES = new Map([
  [16, "icp4"],
  [32, "icp5"],
  [64, "icp6"],
  [128, "ic07"],
  [256, "ic08"],
  [512, "ic09"],
  [1024, "ic10"]
]);
const COLORS = Object.freeze({
  background: "#07111C",
  backgroundAccent: "#102A3A",
  foreground: "#F3F6F8",
  orange: "#F06418"
});

const LEFT_BRACKET = [
  [382, 218],
  [288, 218],
  [220, 306],
  [220, 718],
  [288, 806],
  [382, 806]
];
const RIGHT_BRACKET = LEFT_BRACKET.map(([x, y]) => [1024 - x, y]);
const CROWN = [
  [442, 368],
  [512, 286],
  [582, 368],
  [552, 390],
  [512, 344],
  [472, 390]
];

function xmlEscape(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function points(values) {
  return values.map(([x, y]) => `${x},${y}`).join(" ");
}

function markSvg({ background, bracket, ballOutline, description }) {
  const backgroundElements =
    background === undefined
      ? ""
      : `
  <rect width="1024" height="1024" rx="196" fill="${background}"/>
  <path d="M40 744 744 40h240v240L280 984H40Z" fill="${COLORS.backgroundAccent}" opacity=".42"/>
  <rect x="34" y="34" width="956" height="956" rx="166" fill="none" stroke="${COLORS.foreground}" stroke-opacity=".12" stroke-width="12"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="${xmlEscape(description)}">
${backgroundElements}
  <polyline points="${points(LEFT_BRACKET)}" fill="none" stroke="${bracket}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>
  <polyline points="${points(RIGHT_BRACKET)}" fill="none" stroke="${bracket}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="512" cy="512" r="258" fill="${ballOutline}"/>
  <circle cx="512" cy="512" r="229" fill="${COLORS.orange}"/>
  <g fill="none" stroke="${COLORS.background}" stroke-width="26" stroke-linecap="round">
    <path d="M284 512h456"/>
    <path d="M512 284v456"/>
    <path d="M512 284c-112 58-166 132-166 228s54 170 166 228"/>
    <path d="M512 284c112 58 166 132 166 228s-54 170-166 228"/>
  </g>
  <polygon points="${points(CROWN)}" fill="${COLORS.foreground}"/>
</svg>
`;
}

function sourceFiles() {
  return new Map([
    [
      resolve(SOURCE_ROOT, "app-icon.svg"),
      markSvg({
        background: COLORS.background,
        ballOutline: COLORS.foreground,
        bracket: COLORS.orange,
        description:
          "CBB Dynasty basketball framed by tournament bracket rails and a crown arc"
      })
    ],
    [
      resolve(SOURCE_ROOT, "mark-on-dark.svg"),
      markSvg({
        ballOutline: COLORS.foreground,
        bracket: COLORS.orange,
        description: "CBB Dynasty mark for dark surfaces"
      })
    ],
    [
      resolve(SOURCE_ROOT, "mark-on-light.svg"),
      markSvg({
        ballOutline: COLORS.background,
        bracket: COLORS.background,
        description: "CBB Dynasty mark for light surfaces"
      })
    ]
  ]);
}

function publicIconSvg() {
  return markSvg({
    background: COLORS.background,
    ballOutline: COLORS.foreground,
    bracket: COLORS.orange,
    description: "CBB Dynasty application favicon"
  });
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const fraction =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)
        );
  return Math.hypot(px - (ax + fraction * dx), py - (ay + fraction * dy));
}

function distanceToPolyline(px, py, polyline) {
  let distance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < polyline.length; index += 1) {
    const [ax, ay] = polyline[index - 1];
    const [bx, by] = polyline[index];
    distance = Math.min(distance, distanceToSegment(px, py, ax, ay, bx, by));
  }
  return distance;
}

function pointInPolygon(px, py, polygon) {
  let inside = false;
  for (
    let current = 0, previous = polygon.length - 1;
    current < polygon.length;
    previous = current, current += 1
  ) {
    const [currentX, currentY] = polygon[current];
    const [previousX, previousY] = polygon[previous];
    const intersects =
      currentY > py !== previousY > py &&
      px <
        ((previousX - currentX) * (py - currentY)) / (previousY - currentY) +
          currentX;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInRoundedSquare(x, y, inset, radius) {
  const min = inset;
  const max = 1024 - inset;
  if (x < min || x > max || y < min || y > max) {
    return false;
  }
  const nearestX = Math.max(min + radius, Math.min(max - radius, x));
  const nearestY = Math.max(min + radius, Math.min(max - radius, y));
  return Math.hypot(x - nearestX, y - nearestY) <= radius;
}

function bezierPoint(start, control1, control2, end, fraction) {
  const inverse = 1 - fraction;
  const a = inverse * inverse * inverse;
  const b = 3 * inverse * inverse * fraction;
  const c = 3 * inverse * fraction * fraction;
  const d = fraction * fraction * fraction;
  return [
    a * start[0] + b * control1[0] + c * control2[0] + d * end[0],
    a * start[1] + b * control1[1] + c * control2[1] + d * end[1]
  ];
}

function curvePolyline(side) {
  const values = [];
  const direction = side === "left" ? -1 : 1;
  for (let index = 0; index <= 48; index += 1) {
    values.push(
      bezierPoint(
        [512, 284],
        [512 + direction * 112, 342],
        [512 + direction * 166, 416],
        [512 + direction * 166, 512],
        index / 48
      )
    );
  }
  for (let index = 1; index <= 48; index += 1) {
    values.push(
      bezierPoint(
        [512 + direction * 166, 512],
        [512 + direction * 166, 608],
        [512 + direction * 112, 682],
        [512, 740],
        index / 48
      )
    );
  }
  return values;
}

const LEFT_SEAM = curvePolyline("left");
const RIGHT_SEAM = curvePolyline("right");
const COLOR_BYTES = Object.fromEntries(
  Object.entries(COLORS).map(([name, value]) => [
    name,
    [
      Number.parseInt(value.slice(1, 3), 16),
      Number.parseInt(value.slice(3, 5), 16),
      Number.parseInt(value.slice(5, 7), 16),
      255
    ]
  ])
);

function blend(base, overlay, opacity) {
  return [
    Math.round(base[0] * (1 - opacity) + overlay[0] * opacity),
    Math.round(base[1] * (1 - opacity) + overlay[1] * opacity),
    Math.round(base[2] * (1 - opacity) + overlay[2] * opacity),
    255
  ];
}

function samplePlatformIcon(x, y) {
  if (!pointInRoundedSquare(x, y, 0, 196)) {
    return [0, 0, 0, 0];
  }
  let color = COLOR_BYTES.background;
  if (
    pointInPolygon(x, y, [
      [40, 744],
      [744, 40],
      [984, 40],
      [984, 280],
      [280, 984],
      [40, 984]
    ])
  ) {
    color = blend(color, COLOR_BYTES.backgroundAccent, 0.42);
  }
  const innerEdge =
    pointInRoundedSquare(x, y, 34, 166) && !pointInRoundedSquare(x, y, 46, 154);
  if (innerEdge) {
    color = blend(color, COLOR_BYTES.foreground, 0.12);
  }
  if (
    distanceToPolyline(x, y, LEFT_BRACKET) <= 23 ||
    distanceToPolyline(x, y, RIGHT_BRACKET) <= 23
  ) {
    color = COLOR_BYTES.orange;
  }
  const centerDistance = Math.hypot(x - 512, y - 512);
  if (centerDistance <= 258) {
    color = COLOR_BYTES.foreground;
  }
  if (centerDistance <= 229) {
    color = COLOR_BYTES.orange;
  }
  if (
    centerDistance <= 229 &&
    (Math.abs(y - 512) <= 13 ||
      Math.abs(x - 512) <= 13 ||
      distanceToPolyline(x, y, LEFT_SEAM) <= 13 ||
      distanceToPolyline(x, y, RIGHT_SEAM) <= 13)
  ) {
    color = COLOR_BYTES.background;
  }
  if (pointInPolygon(x, y, CROWN)) {
    color = COLOR_BYTES.foreground;
  }
  return color;
}

function renderIcon(size) {
  const samples = size >= 512 ? 2 : 4;
  const sampleCount = samples * samples;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const totals = [0, 0, 0, 0];
      for (let sampleY = 0; sampleY < samples; sampleY += 1) {
        for (let sampleX = 0; sampleX < samples; sampleX += 1) {
          const sourceX = ((x + (sampleX + 0.5) / samples) / size) * 1024;
          const sourceY = ((y + (sampleY + 0.5) / samples) / size) * 1024;
          const color = samplePlatformIcon(sourceX, sourceY);
          for (let channel = 0; channel < 4; channel += 1) {
            totals[channel] += color[channel];
          }
        }
      }
      const offset = (y * size + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        rgba[offset + channel] = Math.round(totals[channel] / sampleCount);
      }
    }
  }
  return rgba;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const value of buffer) {
    crc = CRC_TABLE[(crc ^ value) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 8 + data.length);
  return chunk;
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const scanlines = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y += 1) {
    const destination = y * (width * 4 + 1);
    scanlines[destination] = 0;
    rgba.copy(scanlines, destination + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function createIco(pngBySize) {
  const images = ICO_SIZES.map((size) => ({ data: pngBySize.get(size), size }));
  const directoryLength = 6 + images.length * 16;
  const directory = Buffer.alloc(directoryLength);
  directory.writeUInt16LE(0, 0);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);
  let offset = directoryLength;
  images.forEach(({ data, size }, index) => {
    const entry = 6 + index * 16;
    directory[entry] = size === 256 ? 0 : size;
    directory[entry + 1] = size === 256 ? 0 : size;
    directory[entry + 2] = 0;
    directory[entry + 3] = 0;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(data.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([directory, ...images.map(({ data }) => data)]);
}

function createIcns(pngBySize) {
  const chunks = [...ICNS_TYPES].map(([size, type]) => {
    const data = pngBySize.get(size);
    const chunk = Buffer.alloc(8 + data.length);
    chunk.write(type, 0, 4, "ascii");
    chunk.writeUInt32BE(chunk.length, 4);
    data.copy(chunk, 8);
    return chunk;
  });
  const header = Buffer.alloc(8);
  header.write("icns", 0, 4, "ascii");
  header.writeUInt32BE(
    8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0),
    4
  );
  return Buffer.concat([header, ...chunks]);
}

function placeRgba(destination, destinationWidth, source, sourceWidth, x, y) {
  const sourceHeight = source.length / 4 / sourceWidth;
  for (let sourceY = 0; sourceY < sourceHeight; sourceY += 1) {
    const targetStart = ((y + sourceY) * destinationWidth + x) * 4;
    source.copy(
      destination,
      targetStart,
      sourceY * sourceWidth * 4,
      (sourceY + 1) * sourceWidth * 4
    );
  }
}

function fillRect(rgba, width, x, y, rectWidth, rectHeight, color) {
  for (let row = y; row < y + rectHeight; row += 1) {
    for (let column = x; column < x + rectWidth; column += 1) {
      const offset = (row * width + column) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        rgba[offset + channel] = color[channel];
      }
    }
  }
}

function contactSheet(iconBySize) {
  const width = 1400;
  const height = 840;
  const rgba = Buffer.alloc(width * height * 4);
  fillRect(rgba, width, 0, 0, width, height, [5, 11, 18, 255]);
  fillRect(rgba, width, 64, 64, 1272, 456, [8, 21, 34, 255]);
  fillRect(rgba, width, 64, 560, 616, 216, [243, 246, 248, 255]);
  fillRect(rgba, width, 720, 560, 616, 216, [12, 27, 41, 255]);

  const icon512 = iconBySize.get(512);
  const icon256 = iconBySize.get(256);
  const icon128 = iconBySize.get(128);
  const icon64 = iconBySize.get(64);
  const icon32 = iconBySize.get(32);
  const icon16 = iconBySize.get(16);
  placeRgba(rgba, width, icon512, 512, 104, 24);
  placeRgba(rgba, width, icon256, 256, 696, 128);
  placeRgba(rgba, width, icon128, 128, 1000, 192);
  placeRgba(rgba, width, icon64, 64, 1176, 224);
  placeRgba(rgba, width, icon32, 32, 1272, 240);
  placeRgba(rgba, width, icon16, 16, 1320, 248);
  placeRgba(rgba, width, icon128, 128, 160, 604);
  placeRgba(rgba, width, icon64, 64, 352, 636);
  placeRgba(rgba, width, icon32, 32, 480, 652);
  placeRgba(rgba, width, icon128, 128, 816, 604);
  placeRgba(rgba, width, icon64, 64, 1008, 636);
  placeRgba(rgba, width, icon32, 32, 1136, 652);
  return encodePng(width, height, rgba);
}

async function sha256(path) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

function assetPath(path) {
  return relative(DESKTOP_ROOT, path).replaceAll("\\", "/");
}

async function assetRecord(path, dimensions) {
  const data = await readFile(path);
  return {
    bytes: data.length,
    ...(dimensions === undefined ? {} : { dimensions }),
    sha256: createHash("sha256").update(data).digest("hex")
  };
}

async function writeManifest() {
  const files = {};
  for (const [path] of sourceFiles()) {
    files[assetPath(path)] = await assetRecord(path);
  }
  const publicIcon = resolve(PUBLIC_ROOT, "app-mark.svg");
  files[assetPath(publicIcon)] = await assetRecord(publicIcon);
  for (const size of ICON_SIZES) {
    const path = resolve(PLATFORM_ROOT, "linux", `${size}x${size}.png`);
    files[assetPath(path)] = await assetRecord(path, `${size}x${size}`);
  }
  for (const path of [
    resolve(PLATFORM_ROOT, "windows/icon.ico"),
    resolve(PLATFORM_ROOT, "mac/icon.icns"),
    resolve(EVIDENCE_ROOT, "contact-sheet.png")
  ]) {
    files[assetPath(path)] = await assetRecord(path);
  }
  const manifest = {
    colors: COLORS,
    files,
    generator: "scripts/brand-assets.mjs",
    generatorVersion: GENERATOR_VERSION,
    notes: [
      "Original system-generated vector identity; not artist-reviewed.",
      "No Auburn, NCAA, conference, or third-party sports marks are used.",
      "Binary assets are deterministic outputs of the pinned Node toolchain."
    ],
    schemaVersion: 1
  };
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
}

export async function generateBrandAssets() {
  await rm(SOURCE_ROOT, { force: true, recursive: true });
  await rm(PLATFORM_ROOT, { force: true, recursive: true });
  await rm(EVIDENCE_ROOT, { force: true, recursive: true });
  await mkdir(SOURCE_ROOT, { recursive: true });
  await mkdir(resolve(PLATFORM_ROOT, "linux"), { recursive: true });
  await mkdir(resolve(PLATFORM_ROOT, "windows"), { recursive: true });
  await mkdir(resolve(PLATFORM_ROOT, "mac"), { recursive: true });
  await mkdir(PUBLIC_ROOT, { recursive: true });
  await mkdir(EVIDENCE_ROOT, { recursive: true });

  const sources = sourceFiles();
  for (const [path, source] of sources) {
    await writeFile(path, source);
  }
  await writeFile(resolve(PUBLIC_ROOT, "app-mark.svg"), publicIconSvg());

  const pngBySize = new Map();
  const rgbaBySize = new Map();
  for (const size of ICON_SIZES) {
    const rgba = renderIcon(size);
    const png = encodePng(size, size, rgba);
    rgbaBySize.set(size, rgba);
    pngBySize.set(size, png);
    await writeFile(
      resolve(PLATFORM_ROOT, "linux", `${size}x${size}.png`),
      png
    );
  }
  await writeFile(
    resolve(PLATFORM_ROOT, "windows/icon.ico"),
    createIco(pngBySize)
  );
  await writeFile(
    resolve(PLATFORM_ROOT, "mac/icon.icns"),
    createIcns(pngBySize)
  );
  await writeFile(
    resolve(EVIDENCE_ROOT, "contact-sheet.png"),
    contactSheet(rgbaBySize)
  );
  await writeManifest();
}

function parsePng(buffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buffer.subarray(0, 8).equals(signature)) {
    throw new Error("PNG signature is invalid");
  }
  let offset = 8;
  let width;
  let height;
  const imageData = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    const storedCrc = buffer.readUInt32BE(offset + 8 + length);
    const actualCrc = crc32(buffer.subarray(offset + 4, offset + 8 + length));
    if (storedCrc !== actualCrc) {
      throw new Error(`PNG ${type} CRC is invalid`);
    }
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6) {
        throw new Error("PNG must use 8-bit RGBA pixels");
      }
    } else if (type === "IDAT") {
      imageData.push(data);
    } else if (!["IEND"].includes(type)) {
      throw new Error(`Unexpected PNG chunk ${type}; assets must be stripped`);
    }
    offset += length + 12;
  }
  if (width === undefined || height === undefined) {
    throw new Error("PNG is missing IHDR");
  }
  const scanlines = inflateSync(Buffer.concat(imageData));
  const expectedLength = height * (width * 4 + 1);
  if (scanlines.length !== expectedLength) {
    throw new Error("PNG scanline size is invalid");
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const source = row * (width * 4 + 1);
    if (scanlines[source] !== 0) {
      throw new Error("Generated PNGs must use deterministic filter zero");
    }
    scanlines.copy(rgba, row * width * 4, source + 1, source + 1 + width * 4);
  }
  return { height, rgba, width };
}

function luminance([red, green, blue]) {
  const channels = [red, green, blue].map((value) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(left, right) {
  const lighter = Math.max(luminance(left), luminance(right));
  const darker = Math.min(luminance(left), luminance(right));
  return (lighter + 0.05) / (darker + 0.05);
}

function pixelHeuristics({ rgba, width, height }) {
  let opaque = 0;
  let orange = 0;
  let foreground = 0;
  for (let offset = 0; offset < rgba.length; offset += 4) {
    const alpha = rgba[offset + 3];
    if (alpha >= 32) {
      opaque += 1;
    }
    if (
      rgba[offset] > 170 &&
      rgba[offset + 1] >= 48 &&
      rgba[offset + 1] < 170 &&
      rgba[offset + 2] < 100 &&
      alpha > 96
    ) {
      orange += 1;
    }
    if (
      rgba[offset] >= 150 &&
      rgba[offset + 1] >= 150 &&
      rgba[offset + 2] >= 150 &&
      Math.max(rgba[offset], rgba[offset + 1], rgba[offset + 2]) -
        Math.min(rgba[offset], rgba[offset + 1], rgba[offset + 2]) <
        48 &&
      alpha > 96
    ) {
      foreground += 1;
    }
  }
  const pixels = width * height;
  return {
    foregroundRatio: foreground / pixels,
    occupancyRatio: opaque / pixels,
    orangeRatio: orange / pixels
  };
}

function validateSvg(source, name) {
  const prohibited =
    /<(?:script|metadata|foreignObject)\b|\bon[a-z]+\s*=|\b(?:href|src)\s*=|url\s*\(|@import|<!DOCTYPE/i;
  if (prohibited.test(source)) {
    throw new Error(`${name} contains prohibited active or external content`);
  }
  if (
    !source.includes('xmlns="http://www.w3.org/2000/svg"') ||
    !source.includes('viewBox="0 0 1024 1024"')
  ) {
    throw new Error(`${name} is not a normalized 1024-unit SVG`);
  }
  for (const match of source.matchAll(/#[0-9a-f]{6}/gi)) {
    if (
      !Object.values(COLORS)
        .map((color) => color.toLowerCase())
        .includes(match[0].toLowerCase())
    ) {
      throw new Error(`${name} contains an unapproved color ${match[0]}`);
    }
  }
}

function validateIco(buffer) {
  if (
    buffer.length < 6 ||
    buffer.readUInt16LE(0) !== 0 ||
    buffer.readUInt16LE(2) !== 1
  ) {
    throw new Error("Windows icon has invalid ICO magic");
  }
  const count = buffer.readUInt16LE(4);
  if (count !== ICO_SIZES.length) {
    throw new Error(`Windows icon must contain ${ICO_SIZES.length} entries`);
  }
  const dimensions = [];
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const width = buffer[entry] || 256;
    const height = buffer[entry + 1] || 256;
    const length = buffer.readUInt32LE(entry + 8);
    const offset = buffer.readUInt32LE(entry + 12);
    if (width !== height || offset + length > buffer.length) {
      throw new Error("Windows icon directory entry is invalid");
    }
    const parsed = parsePng(buffer.subarray(offset, offset + length));
    if (parsed.width !== width || parsed.height !== height) {
      throw new Error("Windows icon embedded PNG dimensions are inconsistent");
    }
    dimensions.push(width);
  }
  if (dimensions.join(",") !== ICO_SIZES.join(",")) {
    throw new Error("Windows icon sizes are incomplete or out of order");
  }
}

function validateIcns(buffer) {
  if (
    buffer.length < 8 ||
    buffer.toString("ascii", 0, 4) !== "icns" ||
    buffer.readUInt32BE(4) !== buffer.length
  ) {
    throw new Error("macOS icon has invalid ICNS magic or length");
  }
  const expected = new Set(ICNS_TYPES.values());
  let offset = 8;
  while (offset < buffer.length) {
    const type = buffer.toString("ascii", offset, offset + 4);
    const length = buffer.readUInt32BE(offset + 4);
    if (length < 8 || offset + length > buffer.length) {
      throw new Error(`macOS icon chunk ${type} is malformed`);
    }
    if (!expected.delete(type)) {
      throw new Error(`macOS icon chunk ${type} is unexpected or duplicated`);
    }
    parsePng(buffer.subarray(offset + 8, offset + length));
    offset += length;
  }
  if (expected.size !== 0) {
    throw new Error(
      `macOS icon is missing chunks: ${[...expected].sort().join(", ")}`
    );
  }
}

export async function validateBrandAssets() {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
  if (
    manifest.schemaVersion !== 1 ||
    manifest.generatorVersion !== GENERATOR_VERSION
  ) {
    throw new Error(
      "Brand manifest schema or generator version is unsupported"
    );
  }

  for (const [path] of sourceFiles()) {
    validateSvg(await readFile(path, "utf8"), assetPath(path));
  }
  validateSvg(
    await readFile(resolve(PUBLIC_ROOT, "app-mark.svg"), "utf8"),
    "public/brand/app-mark.svg"
  );
  const publicIcon = await readFile(
    resolve(PUBLIC_ROOT, "app-mark.svg"),
    "utf8"
  );
  if (publicIcon !== publicIconSvg()) {
    throw new Error("Public favicon is not the canonical generated variant");
  }

  const observedHashes = new Set();
  for (const [file, expected] of Object.entries(manifest.files)) {
    const path = resolve(DESKTOP_ROOT, file);
    const digest = await sha256(path);
    if (digest !== expected.sha256) {
      throw new Error(`${file} does not match the deterministic manifest`);
    }
    if (observedHashes.has(digest)) {
      throw new Error(`${file} unexpectedly duplicates another asset hash`);
    }
    observedHashes.add(digest);
  }

  for (const size of ICON_SIZES) {
    const png = parsePng(
      await readFile(resolve(PLATFORM_ROOT, "linux", `${size}x${size}.png`))
    );
    if (png.width !== size || png.height !== size) {
      throw new Error(`Linux ${size}px icon dimensions are invalid`);
    }
    const metrics = pixelHeuristics(png);
    if (
      metrics.occupancyRatio < 0.87 ||
      metrics.occupancyRatio > 0.995 ||
      metrics.orangeRatio < 0.08 ||
      metrics.foregroundRatio < 0.005
    ) {
      throw new Error(
        `Linux ${size}px icon failed occupancy/color heuristics: ${JSON.stringify(metrics)}`
      );
    }
  }

  if (
    contrast(COLOR_BYTES.orange, COLOR_BYTES.background) < 4.5 ||
    contrast(COLOR_BYTES.foreground, COLOR_BYTES.background) < 7
  ) {
    throw new Error("Core mark contrast is below the small-icon threshold");
  }

  validateIco(await readFile(resolve(PLATFORM_ROOT, "windows/icon.ico")));
  validateIcns(await readFile(resolve(PLATFORM_ROOT, "mac/icon.icns")));
  const contact = parsePng(
    await readFile(resolve(EVIDENCE_ROOT, "contact-sheet.png"))
  );
  if (contact.width !== 1400 || contact.height !== 840) {
    throw new Error("Brand contact sheet dimensions are invalid");
  }

  const linuxEntries = (await readdir(resolve(PLATFORM_ROOT, "linux"))).sort(
    (left, right) => left.localeCompare(right, undefined, { numeric: true })
  );
  const expectedEntries = ICON_SIZES.map((size) => `${size}x${size}.png`);
  if (linuxEntries.join(",") !== expectedEntries.join(",")) {
    throw new Error("Linux icon directory contains missing or ambiguous files");
  }

  return {
    contrast: {
      foregroundOnBackground: contrast(
        COLOR_BYTES.foreground,
        COLOR_BYTES.background
      ),
      orangeOnBackground: contrast(COLOR_BYTES.orange, COLOR_BYTES.background)
    },
    files: Object.keys(manifest.files).length,
    iconSizes: ICON_SIZES,
    status: "passed"
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] ?? "validate";
  if (command === "generate") {
    await generateBrandAssets();
  } else if (command !== "validate") {
    throw new Error("Usage: brand-assets.mjs <generate|validate>");
  }
  const result = await validateBrandAssets();
  console.log(
    `Brand assets ${result.status}: ${result.files} files, ${result.iconSizes.length} PNG sizes`
  );
  console.log(
    `Contrast: orange ${result.contrast.orangeOnBackground.toFixed(2)}:1; foreground ${result.contrast.foregroundOnBackground.toFixed(2)}:1`
  );
}
