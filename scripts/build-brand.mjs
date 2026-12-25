#!/usr/bin/env node
/*
 * The company mark, from one definition (docs/brand/README.md):
 *
 *   node scripts/build-brand.mjs           write every file
 *   node scripts/build-brand.mjs --check   fail if a written file differs
 *
 * One tile is one result. Seven of nine spell a U; the last one, in the
 * palette's hottest ink, is the result the reader picked. Everything is
 * whole pixels on a 16-unit grid, so the PNGs are drawn here and no renderer
 * is needed.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Tiles in the order they light: down the left, along the bench, up. */
export const LIT = [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0]];
export const UNLIT = [[1, 0], [1, 1]];
export const INK = { ground: "#0e0804", tile: "#ff7a1a", picked: "#fff6e8", unlit: "#3d2110" };
export const ON_LIGHT = { tile: "#c94f06", picked: "#7a2f03" };

/* A tile is four units, the gap one: the mark is 14 x 14. */
export const TILE = 4, STEP = 5, MARK = 14;
const squares = (at) => at.map(([x, y]) => `M${x * STEP} ${y * STEP}h${TILE}v${TILE}h-${TILE}z`).join("");
const rest = squares(LIT.slice(0, -1)), last = squares(LIT.slice(-1));
export const svg = (box, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" shape-rendering="crispEdges">${body}</svg>\n`;
const inks = ({ tile, picked }) => `<path fill="${tile}" d="${rest}"/><path fill="${picked}" d="${last}"/>`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** An opaque PNG: the mark at `unit` px per grid unit, centred on the ground.
    The unlit places show from 100 px up, where the grid can be read. */
export function png(size, unit) {
  const start = Math.round((size - MARK * unit) / 2);
  const rows = Buffer.alloc((size * 3 + 1) * size);
  const fill = (x0, y0, w, h, hex) => {
    const ink = rgb(hex);
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) rows.set(ink, y * (size * 3 + 1) + 1 + x * 3);
  };
  fill(0, 0, size, size, INK.ground);
  const tile = ([x, y], hex) =>
    fill(start + x * STEP * unit, start + y * STEP * unit, TILE * unit, TILE * unit, hex);
  if (size >= 100) for (const at of UNLIT) tile(at, INK.unlit);
  LIT.forEach((at, i) => tile(at, i === LIT.length - 1 ? INK.picked : INK.tile));
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const FILES = {
  // A browser tab gives 16 px: a one-unit margin, no unlit tiles.
  "public/favicon.svg": svg("-1 -1 16 16", `<path fill="${INK.ground}" d="M-1 -1h16v16h-16z"/>${inks(INK)}`),
  // Home screens round the corners off, or cut a circle: every tile stays
  // inside the middle 80%, the part Android promises to show.
  "public/apple-touch-icon.png": png(180, 8),
  "public/icon-192.png": png(192, 7),
  "public/icon-512.png": png(512, 20),
  "docs/brand/mark.svg": svg(`0 0 ${MARK} ${MARK}`, inks(INK)),
  "docs/brand/mark-on-light.svg": svg(`0 0 ${MARK} ${MARK}`, inks(ON_LIGHT)),
  "docs/brand/mark-one-colour.svg": svg(`0 0 ${MARK} ${MARK}`, `<path fill="currentColor" d="${rest}${last}"/>`),
};

/** The pixels of a PNG written above: its IDAT follows the 33-byte header.
    Compared in place of the file, since zlib's output varies by version. */
const pixels = (file) => inflateSync(file.subarray(41, 41 + file.readUInt32BE(33)));
export const same = (name, have, want) => {
  if (have.equals(want)) return true;
  if (!name.endsWith(".png")) return false;
  try { return pixels(have).equals(pixels(want)) && have.subarray(0, 33).equals(want.subarray(0, 33)); } catch { return false; }
};

/** Writes the files, or with --check names the ones that differ and fails. */
export function put(files, script) {
  const stale = [];
  for (const [name, data] of Object.entries(files)) {
    const path = join(root, name), bytes = Buffer.from(data);
    if (process.argv.includes("--check")) {
      let have = null;
      try { have = readFileSync(path); } catch { /* reported below */ }
      if (!have || !same(name, have, bytes)) stale.push(name);
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    console.log(`${name}  ${bytes.length} bytes`);
  }
  if (stale.length) {
    console.error(`Out of date, run node ${script}: ${stale.join(", ")}`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) put(FILES, "scripts/build-brand.mjs");
