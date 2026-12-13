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

const GENERATOR_VERSION = 2;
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
  foreground: "#FCEFD3",
  orange: "#FF6800"
});

// Each closed contour starts with a point. Following entries are line ends
// or cubic Bézier segments (two controls and an end), in 1024-unit space.
const ORIGINAL_DOME = [
  [
    [499, 129],
    [443, 131, 392, 150, 351, 181],
    [395, 193, 430, 226, 443, 273],
    [461, 270, 481, 269, 499, 269]
  ],
  [
    [320, 203],
    [259, 254, 218, 329, 213, 412],
    [246, 350, 320, 298, 418, 277],
    [405, 233, 365, 202, 320, 203]
  ],
  [
    [242, 413],
    [275, 360, 338, 323, 421, 303],
    [422, 344, 400, 380, 378, 413]
  ],
  [
    [409, 413],
    [432, 379, 448, 343, 447, 299],
    [465, 297, 482, 296, 499, 296],
    [499, 413]
  ]
];
const COMPACT_DOME = [
  [
    [492, 108],
    [433, 111, 379, 131, 335, 168],
    [385, 182, 428, 219, 443, 270],
    [459, 268, 475, 267, 492, 267]
  ],
  [
    [297, 200],
    [236, 254, 194, 337, 192, 433],
    [221, 360, 291, 305, 400, 278],
    [385, 235, 345, 207, 297, 200]
  ],
  [
    [232, 443],
    [259, 382, 322, 338, 406, 318],
    [405, 359, 385, 408, 360, 443]
  ],
  [
    [408, 443],
    [432, 403, 448, 356, 448, 311],
    [462, 309, 478, 308, 492, 308],
    [492, 443]
  ]
];

function colonnade(compact) {
  const column = compact
    ? [
        [-78, 537],
        [-78, 554],
        [-49, 580],
        [-49, 777],
        [-77, 806],
        [-77, 829],
        [77, 829],
        [77, 806],
        [49, 777],
        [49, 580],
        [78, 554],
        [78, 537]
      ]
    : [
        [-75, 494],
        [-75, 517],
        [-56, 521, -43, 532, -43, 548],
        [-43, 746],
        [-53, 747, -61, 757, -61, 769],
        [-71, 769],
        [-71, 789],
        [71, 789],
        [71, 769],
        [61, 769],
        [61, 757, 53, 747, 43, 746],
        [43, 548],
        [43, 532, 56, 521, 75, 517],
        [75, 494]
      ];
  const spacing = compact ? 217 : 205;
  const columns = [512 - spacing, 512, 512 + spacing].map((center) =>
    column.map((segment) =>
      segment.map((value, index) => (index % 2 ? value : center + value))
    )
  );
  return compact
    ? [
        [
          [174, 465],
          [850, 465],
          [850, 537],
          [174, 537]
        ],
        ...columns,
        [
          [172, 829],
          [852, 829],
          [852, 896],
          [172, 896]
        ]
      ]
    : [
        [
          [182, 432],
          [842, 432],
          [817, 480],
          [207, 480]
        ],
        ...columns,
        [
          [199, 804],
          [825, 804],
          [825, 835],
          [199, 835]
        ],
        [
          [162, 849],
          [862, 849],
          [862, 895],
          [162, 895]
        ]
      ];
}

function campusDome(compact) {
  const left = compact ? COMPACT_DOME : ORIGINAL_DOME;
  const right = left.map((contour) =>
    contour.map((segment) =>
      segment.map((value, index) => (index % 2 ? value : 1024 - value))
    )
  );
  // Center the compact drawing (y = 108..896) and enlarge it by 9%
  // to keep the orange panels visible at 16 and 24 pixels.
  function fit(contours) {
    if (!compact) return contours;
    return contours.map((contour) =>
      contour.map((segment) =>
        segment.map((value, index) =>
          Math.round(512 + (value - (index % 2 ? 502 : 512)) * 1.09)
        )
      )
    );
  }
  return { dome: fit([...left, ...right]), stone: fit(colonnade(compact)) };
}

function pathData(contours) {
  return contours
    .map(
      ([start, ...segments]) =>
        `M${start.join(" ")}` +
        segments
          .map(
            (segment) => (segment.length === 2 ? "L" : "C") + segment.join(" ")
          )
          .join("") +
        "Z"
    )
    .join(" ");
}

function markSvg({ compact = false, contained = false, light = false }) {
  const { dome, stone } = campusDome(compact);
  const description = compact
    ? "CBB Dynasty compact Campus Dome"
    : "CBB Dynasty Campus Dome";
  const background = contained
    ? `  <rect width="1024" height="1024" rx="196" fill="${COLORS.background}"/>\n`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="${description}">
${background}  <path fill="${COLORS.orange}" d="${pathData(dome)}"/>
  <path fill="${light ? COLORS.background : COLORS.foreground}" d="${pathData(stone)}"/>
</svg>
`;
}

function sourceFiles() {
  return new Map([
    [resolve(SOURCE_ROOT, "app-icon.svg"), markSvg({ contained: true })],
    [resolve(SOURCE_ROOT, "mark-on-dark.svg"), markSvg({})],
    [resolve(SOURCE_ROOT, "mark-on-light.svg"), markSvg({ light: true })]
  ]);
}

function publicIconSvg() {
  return markSvg({ compact: true, contained: true });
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

// Flatten the same curves used in the SVGs once per icon, then intersect
// each sample row with the edges. This keeps the raster output portable.
function flattenContour([start, ...segments]) {
  const points = [start];
  for (const segment of segments) {
    if (segment.length === 2) {
      points.push(segment);
      continue;
    }
    const from = points.at(-1);
    const [x1, y1, x2, y2, x3, y3] = segment;
    for (let step = 1; step <= 32; step++) {
      points.push(bezierPoint(from, [x1, y1], [x2, y2], [x3, y3], step / 32));
    }
  }
  return points;
}

function rowCrossings(contours, y) {
  const crossings = [];
  for (const points of contours) {
    let [ax, ay] = points.at(-1);
    for (const [bx, by] of points) {
      if (ay > y !== by > y) {
        crossings.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
      }
      ax = bx;
      ay = by;
    }
  }
  return crossings.sort((a, b) => a - b);
}

function renderIcon(size) {
  const { dome, stone } = campusDome(size <= 64);
  const panels = dome.map(flattenContour);
  const pillars = stone.map(flattenContour);
  const samples = size >= 512 ? 2 : 4;
  const scale = 1024 / (size * samples);
  const rgba = Buffer.alloc(size * size * 4);
  const totals = new Uint16Array(size * 4);
  for (let row = 0; row < size; row++) {
    totals.fill(0);
    for (let sy = 0; sy < samples; sy++) {
      const y = (row * samples + sy + 0.5) * scale;
      const roof = rowCrossings(panels, y);
      const crossings = roof.length ? roof : rowCrossings(pillars, y);
      const ink = roof.length ? COLOR_BYTES.orange : COLOR_BYTES.foreground;
      let edge = 0;
      for (let sx = 0; sx < size * samples; sx++) {
        const x = (sx + 0.5) * scale;
        while (edge < crossings.length && x >= crossings[edge]) edge++;
        if (!pointInRoundedSquare(x, y, 0, 196)) continue;
        const color = edge % 2 ? ink : COLOR_BYTES.background;
        const offset = Math.floor(sx / samples) * 4;
        for (let c = 0; c < 4; c++) totals[offset + c] += color[c];
      }
    }
    for (let i = 0; i < totals.length; i += 4) {
      const offset = row * size * 4 + i;
      const covered = totals[i + 3] / 255;
      if (!covered) continue;
      for (let c = 0; c < 3; c++) {
        rgba[offset + c] = Math.round(totals[i + c] / covered);
      }
      rgba[offset + 3] = Math.round(totals[i + 3] / (samples * samples));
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
    for (let xOffset = 0; xOffset < sourceWidth * 4; xOffset += 4) {
      const src = sourceY * sourceWidth * 4 + xOffset;
      const dest = targetStart + xOffset;
      const alpha = source[src + 3] / 255;
      for (let c = 0; c < 3; c++) {
        destination[dest + c] = Math.round(
          source[src + c] * alpha + destination[dest + c] * (1 - alpha)
        );
      }
    }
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
      "Campus Dome: compact through 64px and in the renderer, original from 128px.",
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

export function parsePng(buffer) {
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

function validateIco(buffer, pngBySize) {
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
    if (
      !pngBySize.get(width)?.equals(buffer.subarray(offset, offset + length))
    ) {
      throw new Error(`Windows icon does not match the ${width}px drawing`);
    }
    dimensions.push(width);
  }
  if (dimensions.join(",") !== ICO_SIZES.join(",")) {
    throw new Error("Windows icon sizes are incomplete or out of order");
  }
}

function validateIcns(buffer, pngBySize) {
  if (
    buffer.length < 8 ||
    buffer.toString("ascii", 0, 4) !== "icns" ||
    buffer.readUInt32BE(4) !== buffer.length
  ) {
    throw new Error("macOS icon has invalid ICNS magic or length");
  }
  const expected = new Map([...ICNS_TYPES].map(([size, type]) => [type, size]));
  let offset = 8;
  while (offset < buffer.length) {
    const type = buffer.toString("ascii", offset, offset + 4);
    const length = buffer.readUInt32BE(offset + 4);
    if (length < 8 || offset + length > buffer.length) {
      throw new Error(`macOS icon chunk ${type} is malformed`);
    }
    const size = expected.get(type);
    if (!expected.delete(type)) {
      throw new Error(`macOS icon chunk ${type} is unexpected or duplicated`);
    }
    if (
      !buffer.subarray(offset + 8, offset + length).equals(pngBySize.get(size))
    ) {
      throw new Error(`macOS icon does not match the ${size}px drawing`);
    }
    offset += length;
  }
  if (expected.size !== 0) {
    throw new Error(
      `macOS icon is missing chunks: ${[...expected.keys()].sort().join(", ")}`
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

  for (const [path, expected] of sourceFiles()) {
    const source = await readFile(path, "utf8");
    validateSvg(source, assetPath(path));
    if (source !== expected) {
      throw new Error(
        `${assetPath(path)} is not the canonical Campus Dome drawing`
      );
    }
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

  const pngBySize = new Map();
  for (const size of ICON_SIZES) {
    const bytes = await readFile(
      resolve(PLATFORM_ROOT, "linux", `${size}x${size}.png`)
    );
    pngBySize.set(size, bytes);
    const png = parsePng(bytes);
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

  validateIco(
    await readFile(resolve(PLATFORM_ROOT, "windows/icon.ico")),
    pngBySize
  );
  validateIcns(
    await readFile(resolve(PLATFORM_ROOT, "mac/icon.icns")),
    pngBySize
  );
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
