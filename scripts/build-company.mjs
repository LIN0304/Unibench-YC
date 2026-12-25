#!/usr/bin/env node
/*
 * The company folder (company/README.md): icon, logo, animations, the icon
 * set, the colours and the share images, from the mark's one definition in
 * scripts/build-brand.mjs.
 *
 *   node scripts/build-company.mjs           write every drawing (SVG, JSON, CSS, icon PNGs)
 *   node scripts/build-company.mjs --media   also film them: PNG, GIF, MP4, WebM
 *   node scripts/build-company.mjs --check   fail if a drawing differs
 *
 * --media needs Playwright's Chromium and ffmpeg.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { INK, LIT, MARK, ON_LIGHT, png, put, STEP, TILE, UNLIT } from "./build-brand.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const n = (value) => String(Math.round(value * 1000) / 1000);

/* ---- The name ------------------------------------------------------------ */
/* IBM Plex Mono Bold (SIL Open Font License), as outlines, so a logo needs no
   font. 1000 units an em, 600 a letter, capitals 698 high, baseline at 0. */
const LETTERS = {
  U: "M205 -698V-256Q205 -223 208 -196Q210 -168 220 -149Q229 -130 248 -120Q267 -109 300 -109Q333 -109 352 -120Q371 -130 380 -149Q390 -168 392 -196Q395 -223 395 -256V-698H545V-276Q545 -204 536 -150Q526 -96 499 -60Q472 -24 424 -6Q376 12 300 12Q224 12 176 -6Q128 -24 101 -60Q74 -96 64 -150Q55 -204 55 -276V-698Z",
  n: "M65 0V-516H213V-422H219Q228 -444 241 -463Q254 -482 272 -496Q291 -511 316 -520Q340 -528 371 -528Q408 -528 439 -516Q470 -503 492 -478Q514 -453 526 -417Q539 -381 539 -334V0H391V-314Q391 -414 304 -414Q287 -414 270 -410Q254 -405 241 -396Q228 -386 220 -372Q213 -358 213 -339V0Z",
  i: "M332 -582Q282 -582 262 -602Q243 -623 243 -652V-681Q243 -711 262 -731Q282 -751 332 -751Q382 -751 402 -731Q421 -711 421 -681V-652Q421 -623 402 -602Q382 -582 332 -582ZM94 -115H258V-401H94V-516H406V-115H558V0H94Z",
  B: "M77 -698H322Q425 -698 480 -648Q534 -598 534 -512Q534 -452 504 -416Q475 -381 420 -365V-359Q485 -343 520 -303Q556 -263 556 -192Q556 -104 500 -52Q445 0 345 0H77ZM299 -105Q353 -105 378 -123Q403 -141 403 -189V-218Q403 -266 378 -284Q353 -302 299 -302H223V-105ZM280 -402Q333 -402 357 -420Q381 -437 381 -483V-513Q381 -559 357 -576Q333 -593 280 -593H223V-402Z",
  e: "M314 12Q184 12 117 -60Q50 -132 50 -256Q50 -319 68 -370Q85 -420 118 -456Q150 -491 196 -510Q243 -528 301 -528Q359 -528 405 -510Q451 -491 483 -457Q515 -423 532 -374Q550 -326 550 -266V-222H197V-213Q197 -163 228 -132Q259 -102 319 -102Q365 -102 398 -120Q431 -137 455 -166L535 -79Q505 -42 451 -15Q397 12 314 12ZM302 -422Q254 -422 226 -392Q197 -363 197 -313V-305H405V-313Q405 -364 378 -393Q350 -422 302 -422Z",
  c: "M321 12Q260 12 212 -6Q163 -25 130 -60Q96 -95 78 -145Q60 -195 60 -258Q60 -321 78 -371Q96 -421 130 -456Q163 -491 212 -510Q260 -528 320 -528Q405 -528 456 -494Q508 -459 535 -402L421 -340Q407 -370 384 -390Q362 -410 320 -410Q269 -410 242 -380Q214 -351 214 -300V-216Q214 -165 242 -136Q269 -106 322 -106Q365 -106 390 -126Q414 -146 431 -178L543 -114Q515 -57 462 -22Q408 12 321 12Z",
  h: "M65 -740H213V-422H219Q228 -444 241 -463Q254 -482 272 -496Q291 -511 316 -520Q340 -528 371 -528Q408 -528 439 -516Q470 -503 492 -478Q514 -453 526 -417Q539 -381 539 -334V0H391V-314Q391 -414 304 -414Q287 -414 270 -410Q254 -405 241 -396Q228 -386 220 -372Q213 -358 213 -339V0H65Z",
};
const NAME = "UniBench";
const [ADVANCE, CAP] = [600, 698];

/* ---- Movement ------------------------------------------------------------ */
/* A tile lights white-hot and cools to ember; the picked one stays hot. The
   order is the pen's. With reduced motion the finished drawing stands. */
const COOL = 0.26;
const BEAT = 0.11;
const lights = (hot, ink) => `@keyframes on{0%{opacity:0;fill:${hot}}1%{opacity:1;fill:${hot}}100%{opacity:1;fill:${ink}}}`;
const still = "@media(prefers-reduced-motion:reduce){*{animation:none!important}}";
const drawing = (box, body, css = "", label = "UniBench") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(n).join(" ")}" role="img" aria-label="${label}">${css && `<style>${css}${still}</style>`}${body}</svg>\n`;
const rect = (x, y, fill, more = "", side = TILE) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(side)}" height="${n(side)}" fill="${fill}" shape-rendering="crispEdges"${more}/>`;
const ground = ([x, y, w, h], ink = INK.ground) => `<path fill="${ink}" d="M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z"/>`;
const last = LIT.length - 1;
const mark = ({ tile, picked }, more = () => "") =>
  LIT.map(([x, y], i) => rect(x * STEP, y * STEP, i === last ? picked : tile, more(i))).join("");
const delay = (seconds, name = "on", rest = "") => ` style="animation:${name} ${rest || `${COOL}s linear`} ${n(seconds)}s both"`;

/* The app icon's square, as the 512 px file has it: the mark on the ground,
   with the two unlit places faintly there. The bare mark has neither. */
const APP = [-5.8, -5.8, 25.6, 25.6];
const TRIM = [0, 0, MARK, MARK];
const plate = ground(APP) + UNLIT.map(([x, y]) => rect(x * STEP, y * STEP, INK.unlit)).join("");

/** The tiles light, one after the other, and stay lit. */
const START = 0.2;
const reveal = (box, back = "") =>
  drawing(
    box,
    back + mark(INK, (i) => delay(START + i * BEAT, i === last ? "hot" : "on")),
    lights(INK.picked, INK.tile) + "@keyframes hot{0%{opacity:0}1%{opacity:1}100%{opacity:1}}",
  );

/** Loading: the U lights and goes out along the same path, without a seam. */
const LOOP = 16 * BEAT;
const loading = (box, back = "") => {
  const part = (seconds) => `${n((seconds / LOOP) * 100)}%`;
  const [cool, out, dark] = [part(COOL), part(LOOP / 2), part(LOOP / 2 + COOL)];
  const wave = (name, ink) =>
    `@keyframes ${name}{0%{fill:${INK.picked}}${cool}{fill:${ink}}${out}{fill:${ink}}${dark}{fill:${INK.unlit}}99.9%{fill:${INK.unlit}}100%{fill:${INK.picked}}}`;
  return drawing(
    box,
    back + mark(INK, (i) => ` style="animation:${i === last ? "hot" : "on"} ${n(LOOP)}s linear ${n(i * BEAT - LOOP)}s infinite"`),
    wave("on", INK.tile) + wave("hot", INK.picked),
    "Loading",
  );
};

/* ---- The logo: the mark, half its width, and the name -------------------- */
const SIZE = ((MARK * 2) / 3 / CAP) * 1000;
const BASE = MARK - (MARK - (SIZE * CAP) / 1000) / 2;
const letter = (ADVANCE / 1000) * SIZE;
const NAME_AT = MARK * 1.5;
const LOGO = [0, 0, NAME_AT + NAME.length * letter - 0.4, MARK];
const name = (x, y, ink, more = () => "") =>
  [...NAME]
    .map((l, i) => `<path fill="${ink}" transform="translate(${n(x + i * letter)} ${n(y)}) scale(${n(SIZE / 1000)})" d="${LETTERS[l]}"${more(i)}/>`)
    .join("");
const WHITE = "#fbf5ee";
const logo = (inks, ink, back = "", box = LOGO) => drawing(box, back + mark(inks) + name(NAME_AT, BASE, ink));
const room = (by, [x, y, w, h] = LOGO) => [x - by, y - by, w + by * 2, h + by * 2];
const STACK_W = NAME.length * letter;
const stacked = (inks, ink) =>
  drawing(
    [0, 0, STACK_W, MARK * 2 + MARK * 1.05],
    `<g transform="translate(${n((STACK_W - MARK * 2) / 2)} 0) scale(2)">${mark(inks)}</g>${name(0, MARK * 3, ink)}`,
  );
/** The tiles light, then the cursor types the name and leaves. */
const TYPED = START + LIT.length * BEAT + 0.12;
const KEY = 0.075;
const typing = (box, back = "") => {
  const done = TYPED + NAME.length * KEY;
  const all = done + 1.3;
  const at = (seconds) => `${n((seconds / all) * 100)}%`;
  const steps = [...NAME, ""].map((_, i) => `${at(TYPED + i * KEY)}{transform:translateX(${n(i * letter)}px);opacity:1}`).join("");
  const blink = [0.22, 0.44, 0.66, 0.88].map((s, i) => `${at(done + s)}{transform:translateX(${n(NAME.length * letter)}px);opacity:${i % 2}}`).join("");
  return drawing(
    box,
    back +
      mark(INK, (i) => delay(START + i * BEAT, i === last ? "hot" : "on")) +
      name(NAME_AT, BASE, WHITE, (i) => delay(TYPED + (i + 1) * KEY, "key", "1ms steps(1)")) +
      `<rect x="${n(NAME_AT)}" y="${n(BASE - (SIZE * CAP) / 1000)}" width="${n(letter * 0.86)}" height="${n((SIZE * CAP) / 1000)}" fill="${INK.tile}" opacity="0" style="animation:cursor ${n(all)}s steps(1) both"/>`,
    lights(INK.picked, INK.tile) +
      "@keyframes hot{0%{opacity:0}1%{opacity:1}100%{opacity:1}}@keyframes key{0%{opacity:0}100%{opacity:1}}" +
      `@keyframes cursor{0%{opacity:0}${steps}${blink}100%{opacity:0;transform:translateX(${n(NAME.length * letter)}px)}}`,
  );
};

/* ---- The icon set: five tiles by five, 24 units ---------------------------- */
/* X is ember, O the one white-hot tile. The gap has none: nothing is there. */
const ICONS = {
  score: ["....O", "....X", "..X.X", "X.X.X", "X.X.X"],
  compare: ["XXXXO", ".....", "XXX..", ".....", "XX..."],
  source: [".XXXO", "...XX", "..X.X", ".X..X", "X...."],
  gap: ["XX.XX", "X...X", ".....", "X...X", "XX.XX"],
  search: [".XX..", "X..X.", "X..X.", ".XXX.", "....O"],
  report: ["XXXO.", "X..XX", "X...X", "X...X", "XXXXX"],
  check: ["....O", "...X.", "X.X..", ".X...", "....."],
  new: ["..X..", "..X..", "XXOXX", "..X..", "..X.."],
  coding: ["X....", ".X...", "..X..", ".X...", "X..XO"],
  science: [".XXX.", "..X..", ".X.X.", "X.O.X", "XXXXX"],
  agents: ["..O..", "XXXXX", "X.X.X", "XXXXX", ".X.X."],
  safety: ["XXXXX", "X...X", "X.O.X", ".X.X.", "..X.."],
};
const upwards = (a, b) => b[1] - a[1] || a[0] - b[0];
const PEN = {
  compare: (a, b) => a[1] - b[1] || a[0] - b[0],
  report: (a, b) => Math.atan2(a[1] - 2, a[0] - 2) - Math.atan2(b[1] - 2, b[0] - 2),
  gap: (a, b) => Math.atan2(a[1] - 2, a[0] - 2) - Math.atan2(b[1] - 2, b[0] - 2),
  search: (a, b) => Math.atan2(a[1] - 1.4, a[0] - 1.4) - Math.atan2(b[1] - 1.4, b[0] - 1.4),
  check: (a, b) => a[0] - b[0],
  coding: (a, b) => a[1] - b[1] || a[0] - b[0],
  new: (a, b) => Math.hypot(b[0] - 2, b[1] - 2) - Math.hypot(a[0] - 2, a[1] - 2),
};
const tilesOf = (rows) => rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === "." ? [] : [[x, y, c === "O"]])));
const ordered = (id) => {
  const tiles = tilesOf(ICONS[id]).sort(PEN[id] ?? upwards);
  return [...tiles.filter((t) => !t[2]), ...tiles.filter((t) => t[2])];
};
const ICON_BOX = [0, 0, 24, 24];
const ICON_LOOP = 3.2;
const icon = (id, moves) => {
  const tiles = ordered(id);
  const beat = Math.min(0.09, 0.9 / tiles.length);
  const part = (seconds) => `${n((seconds / ICON_LOOP) * 100)}%`;
  // Lights once, rests, and starts again.
  const css = `@keyframes on{0%{opacity:0;fill:${INK.picked}}.1%{opacity:1;fill:${INK.picked}}${part(COOL)}{opacity:1;fill:${INK.tile}}${part(2.1)}{opacity:1;fill:${INK.tile}}${part(2.2)},100%{opacity:0;fill:${INK.tile}}}@keyframes hot{0%{opacity:0}.1%{opacity:1}${part(2.1)}{opacity:1}${part(2.2)},100%{opacity:0}}`;
  return drawing(
    ICON_BOX,
    tiles
      .map(([x, y, hot], i) =>
        rect(
          x * STEP, y * STEP, hot ? INK.picked : INK.tile,
          moves ? ` style="animation:${hot ? "hot" : "on"} ${ICON_LOOP}s linear ${n(i * beat)}s infinite both"` : "",
        ),
      )
      .join(""),
    moves ? css : "",
    id,
  );
};
const names = Object.keys(ICONS);
/** All of them on one sheet, six across. */
const sheet = (moves) => {
  const pitch = 24 + 16;
  return drawing(
    [0, 0, 6 * pitch, 2 * pitch],
    ground([0, 0, 6 * pitch, 2 * pitch]) +
      names
        .map((id, i) => `<svg x="${(i % 6) * pitch + 8}" y="${Math.floor(i / 6) * pitch + 8}" width="24" height="24" viewBox="0 0 24 24">${icon(id, moves).replace(/^<svg[^>]*>|<\/svg>\n$/g, "").replace(/<style>.*?<\/style>/, "")}</svg>`)
        .join(""),
    moves ? icon("score", true).match(/<style>(.*?)<\/style>/)[1].replace(still, "") : "",
    "The UniBench icon set",
  );
};

/* ---- Lottie: the same two movements for apps ------------------------------- */
const rgb = (hex) => [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1e4) / 1e4);
const FPS = 60;
const lottie = (title, seconds, frames) => ({
  v: "5.7.0", fr: FPS, ip: 0, op: Math.round(seconds * FPS), w: 512, h: 512, nm: title, ddd: 0, assets: [],
  layers: LIT.map(([x, y], i) => {
    const { colour, opacity } = frames(i);
    const keys = (list) => (list.length === 1 ? { a: 0, k: list[0][1] } : {
      a: 1,
      k: list.map(([t, s, hold]) => ({ t: Math.round(t * FPS), s: [s].flat(), ...(hold ? { h: 1 } : { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }) })),
    });
    const unit = 24;
    const start = (512 - MARK * unit) / 2;
    return {
      ddd: 0, ind: i + 1, ty: 4, nm: `tile ${i + 1}`, sr: 1, ao: 0, bm: 0, ip: 0, op: Math.round(seconds * FPS), st: 0,
      ks: { o: keys(opacity), r: { a: 0, k: 0 }, p: { a: 0, k: [start + (x * STEP + TILE / 2) * unit, start + (y * STEP + TILE / 2) * unit, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
      shapes: [{
        ty: "gr", nm: "tile", it: [
          { ty: "rc", d: 1, s: { a: 0, k: [TILE * unit, TILE * unit] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 } },
          { ty: "fl", c: keys(colour.map(([t, hex, hold]) => [t, [...rgb(hex), 1], hold])), o: { a: 0, k: 100 }, r: 1 },
          { ty: "tr", p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
        ],
      }],
    };
  }),
});
const REVEAL_FOR = 2.4;
const lottieReveal = lottie("UniBench icon, reveal", REVEAL_FOR, (i) => {
  const on = START + i * BEAT;
  return {
    opacity: [[0, 0, true], [on, 100, true]],
    colour: i === last ? [[0, INK.picked]] : [[0, INK.picked, true], [on, INK.picked], [on + COOL, INK.tile, true]],
  };
});
const lottieLoading = lottie("UniBench icon, loading", LOOP, (i) => {
  const [on, ink] = [i * BEAT, i === last ? INK.picked : INK.tile];
  // Tile i is what tile 0 was i beats ago, so the seam falls between keys.
  const life = [[0, INK.picked], [COOL, ink], [LOOP / 2, ink], [LOOP / 2 + COOL, INK.unlit], [LOOP, INK.unlit]];
  const start = i ? [[0, INK.unlit, true]] : [];
  return { opacity: [[0, 100]], colour: [...start, ...life.map(([t, hex]) => [t + on, hex]).filter(([t]) => t <= LOOP)] };
});

/* ---- Colours, read from the site's own tokens ------------------------------ */
const tokens = readFileSync(join(root, "src/cosmic/tokens.css"), "utf8");
const token = (id) => tokens.match(new RegExp(`--${id}:\\s*(#[0-9a-f]{6})`))[1];
export const COLOURS = [
  ["ground", token("bg"), "The page. Always dark."],
  ["surface", token("surface-raised"), "A plate that lies on the page."],
  ["ember", token("ember"), "The company colour: lit tiles, bars, the headline's second line."],
  ["flare", token("flare"), "Ember's hotter end, in ramps and corners."],
  ["hot", token("hot"), "White heat: the one tile that counts."],
  ["cream", token("lock"), "Only for where you are: the main button, the selection, focus."],
  ["text", token("text-strong"), "Headlines and names."],
  ["muted", token("muted"), "Second-rank text."],
  ["ember-on-light", ON_LIGHT.tile, "The mark's tiles on white or paper."],
  ["hot-on-light", ON_LIGHT.picked, "The mark's picked tile on white or paper."],
];

const HERE = "company";
const SMALL = [[16, 1], [32, 2], [48, 3], [64, 4], [96, 6]];
const LARGE = [[128, 6], [180, 8], [192, 7], [256, 12], [512, 20], [1024, 40]];
/** An .ico holds PNGs behind a small directory. */
const ico = (sizes) => {
  const images = sizes.map(([size, unit]) => [size, png(size, unit)]);
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, data], i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(24, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(([, data]) => data)]);
};
const one = (ink) => ({ tile: ink, picked: ink });
export const FILES = {
  [`${HERE}/icon/unibench-icon.svg`]: drawing(APP, plate + mark(INK)),
  ...Object.fromEntries([...SMALL, ...LARGE].map(([size, unit]) => [`${HERE}/icon/unibench-icon-${size}.png`, png(size, unit)])),
  [`${HERE}/icon/favicon.ico`]: ico(SMALL.slice(0, 3)),
  [`${HERE}/icon/unibench-mark.svg`]: drawing(TRIM, mark(INK)),
  [`${HERE}/icon/unibench-mark-on-light.svg`]: drawing(TRIM, mark(ON_LIGHT)),
  [`${HERE}/icon/unibench-mark-black.svg`]: drawing(TRIM, mark(one("#000000"))),
  [`${HERE}/icon/unibench-mark-white.svg`]: drawing(TRIM, mark(one("#ffffff"))),
  [`${HERE}/logo/unibench-logo.svg`]: logo(INK, WHITE),
  [`${HERE}/logo/unibench-logo-on-light.svg`]: logo(ON_LIGHT, "#1c0f06"),
  [`${HERE}/logo/unibench-logo-on-ground.svg`]: logo(INK, WHITE, ground(room(MARK / 2)), room(MARK / 2)),
  [`${HERE}/logo/unibench-logo-stacked.svg`]: stacked(INK, WHITE),
  [`${HERE}/logo/unibench-logo-stacked-on-light.svg`]: stacked(ON_LIGHT, "#1c0f06"),
  [`${HERE}/animation/unibench-icon-reveal.svg`]: reveal(APP, plate),
  [`${HERE}/animation/unibench-mark-reveal.svg`]: reveal(TRIM),
  [`${HERE}/animation/unibench-icon-loading.svg`]: loading(APP, plate),
  [`${HERE}/animation/unibench-mark-loading.svg`]: loading(TRIM),
  [`${HERE}/animation/unibench-logo-reveal.svg`]: typing(room(10), ground(room(10))),
  [`${HERE}/animation/unibench-icon-reveal.lottie.json`]: `${JSON.stringify(lottieReveal)}\n`,
  [`${HERE}/animation/unibench-icon-loading.lottie.json`]: `${JSON.stringify(lottieLoading)}\n`,
  ...Object.fromEntries(names.flatMap((id) => [
    [`${HERE}/icon-set/${id}.svg`, icon(id, false)],
    [`${HERE}/icon-set/animated/${id}.svg`, icon(id, true)],
  ])),
  [`${HERE}/icon-set/sheet.svg`]: sheet(false),
  [`${HERE}/icon-set/animated/sheet.svg`]: sheet(true),
  [`${HERE}/style/colours.css`]: `/* The company colours, from src/cosmic/tokens.css. */\n:root {\n${COLOURS.map(([id, hex, use]) => `  /* ${use} */\n  --unibench-${id}: ${hex};`).join("\n")}\n}\n`,
  [`${HERE}/style/colours.json`]: `${JSON.stringify(Object.fromEntries(COLOURS.map(([id, hex, use]) => [id, { hex, use }])), null, 2)}\n`,
};

/* ---- Filming ---------------------------------------------------------------- */
async function film() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const work = mkdtempSync(join(tmpdir(), "company-"));
  const read = (path) => readFileSync(join(root, HERE, path), "utf8");
  const ffmpeg = (...args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
  const show = async (svg, width, height, back = "transparent") => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<body style="margin:0;background:${back}">${svg.replace("<svg ", `<svg style="display:block;width:${width}px;height:${height}px" `)}</body>`);
    return page;
  };
  const still = async (from, to, width, height) => {
    const page = await show(read(from), width, height);
    await page.screenshot({ path: join(root, HERE, to), omitBackground: true });
    await page.close();
  };
  for (const id of ["mark", "mark-on-light", "mark-black", "mark-white"]) await still(`icon/unibench-${id}.svg`, `icon/unibench-${id}-1120.png`, 1120, 1120);
  const wide = (svg, height) => Math.round((height * svg.match(/viewBox="([^"]+)"/)[1].split(" ")[2]) / svg.match(/viewBox="([^"]+)"/)[1].split(" ")[3]);
  for (const id of ["logo", "logo-on-light", "logo-on-ground", "logo-stacked", "logo-stacked-on-light"]) {
    const high = id.includes("stacked") ? 1008 : 336;
    await still(`logo/unibench-${id}.svg`, `logo/unibench-${id}.png`, wide(read(`logo/unibench-${id}.svg`), high), high);
  }
  /** Steps every animation in the drawing to a moment and takes its picture. */
  const shoot = async (from, seconds, fps, width, height, clear) => {
    const page = await show(read(from), width, height);
    const folder = mkdtempSync(join(work, "film-"));
    const count = Math.round(seconds * fps);
    for (let i = 0; i < count; i += 1) {
      await page.evaluate((t) => {
        for (const a of document.getAnimations()) { a.pause(); a.currentTime = t * 1000; }
      }, i / fps);
      await page.screenshot({ path: join(folder, `${String(i).padStart(4, "0")}.png`), omitBackground: clear });
    }
    await page.close();
    return folder;
  };
  const gif = (folder, fps, to, hold = 0) =>
    ffmpeg("-framerate", String(fps), "-i", join(folder, "%04d.png"), "-filter_complex", `${hold ? `tpad=stop_mode=clone:stop_duration=${hold},` : ""}split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none`, "-loop", "0", join(root, HERE, to));
  const mp4 = (folder, fps, to, hold = 0) =>
    ffmpeg("-framerate", String(fps), "-i", join(folder, "%04d.png"), "-vf", `${hold ? `tpad=stop_mode=clone:stop_duration=${hold},` : ""}scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`, "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", join(root, HERE, to));
  const webm = (folder, fps, to) =>
    ffmpeg("-framerate", String(fps), "-i", join(folder, "%04d.png"), "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "20", "-b:v", "0", join(root, HERE, to));
  const jobs = [
    async () => {
      const at = await shoot("animation/unibench-icon-reveal.svg", 1.4, 50, 512, 512);
      gif(at, 50, "animation/unibench-icon-reveal.gif", 2);
      const big = await shoot("animation/unibench-icon-reveal.svg", 1.4, 60, 1024, 1024);
      mp4(big, 60, "animation/unibench-icon-reveal.mp4", 1.1);
    },
    async () => {
      const at = await shoot("animation/unibench-icon-loading.svg", LOOP, 50, 512, 512);
      gif(at, 50, "animation/unibench-icon-loading.gif");
      webm(await shoot("animation/unibench-mark-loading.svg", LOOP, 60, 560, 560, true), 60, "animation/unibench-mark-loading.webm");
      webm(await shoot("animation/unibench-mark-reveal.svg", 1.4, 60, 560, 560, true), 60, "animation/unibench-mark-reveal.webm");
    },
    async () => {
      const svg = read("animation/unibench-logo-reveal.svg");
      const w = Math.round(wide(svg, 224) / 2) * 2;
      gif(await shoot("animation/unibench-logo-reveal.svg", 3.1, 50, w, 224), 50, "animation/unibench-logo-reveal.gif", 1.6);
      const W = Math.round(wide(svg, 448) / 2) * 2;
      mp4(await shoot("animation/unibench-logo-reveal.svg", 3.1, 60, W, 448), 60, "animation/unibench-logo-reveal.mp4", 1);
    },
    async () => gif(await shoot("icon-set/animated/sheet.svg", ICON_LOOP, 25, 1200, 400), 25, "icon-set/animated/sheet.gif"),
  ];
  await Promise.all(jobs.map((job) => job()));
  // The pages in company/style and company/social, printed as pictures.
  for (const [from, to, width, height] of [
    ["social/cards.html#share", "social/unibench-share-1200x630.png", 1200, 630],
    ["social/cards.html#banner", "social/unibench-banner-1500x500.png", 1500, 500],
    ["style/style-sheet.html", "style/style-sheet.png", 1600, 1080],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`file://${join(root, HERE, from)}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(root, HERE, to) });
    await page.close();
  }
  await browser.close();
  rmSync(work, { recursive: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  put(FILES, "scripts/build-company.mjs");
  if (process.argv.includes("--media")) {
    mkdirSync(join(root, HERE, "social"), { recursive: true });
    await film();
  }
}
