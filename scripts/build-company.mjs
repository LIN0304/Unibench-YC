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
import {
  INK,
  LIT,
  MARK,
  ON_LIGHT,
  png,
  put,
  STEP,
  TILE,
  UNLIT,
} from "./build-brand.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const n = (value) => String(Math.round(value * 1000) / 1000);

/* ---- The name ------------------------------------------------------------ */
/* Inter at weight 640 (SIL Open Font License), as outlines, so a logo needs no
   font: each letter's width and its shape. 1000 units an em, capitals 728
   high, baseline at 0. */
const LETTERS = {
  U: [
    734,
    "M367 10Q278 10 211 -23Q144 -56 107 -116Q70 -175 70 -254V-728H208V-265Q208 -221 228 -186Q248 -152 283 -132Q319 -112 367 -112Q416 -112 452 -132Q487 -152 507 -186Q526 -221 526 -265V-728H664V-254Q664 -175 627 -116Q590 -56 523 -23Q457 10 367 10Z",
  ],
  n: [
    616,
    "M200 -318V0H65V-546H193L195 -410H185Q208 -480 252 -516Q296 -553 364 -553Q420 -553 462 -528Q504 -504 527 -458Q551 -412 551 -347V0H416V-325Q416 -379 388 -409Q361 -439 312 -439Q280 -439 254 -425Q229 -411 215 -384Q200 -357 200 -318Z",
  ],
  i: [
    266,
    "M65 0V-546H200V0ZM133 -621Q101 -621 79 -642Q56 -663 56 -692Q56 -723 79 -743Q101 -764 133 -764Q164 -764 187 -744Q209 -723 209 -692Q209 -663 187 -642Q164 -621 133 -621Z",
  ],
  B: [
    660,
    "M70 0V-728H353Q432 -728 485 -703Q537 -678 563 -636Q590 -594 590 -540Q590 -496 573 -464Q556 -432 527 -412Q498 -393 461 -384V-377Q501 -375 537 -353Q572 -332 595 -293Q618 -254 618 -199Q618 -142 590 -97Q563 -52 508 -26Q452 0 369 0ZM208 -115H345Q415 -115 446 -141Q477 -168 477 -211Q477 -243 462 -268Q446 -293 417 -308Q389 -322 349 -322H208ZM208 -419H334Q367 -419 394 -431Q421 -444 436 -466Q451 -489 451 -520Q451 -561 422 -587Q393 -614 337 -614H208Z",
  ],
  e: [
    593,
    "M309 11Q226 11 166 -24Q106 -58 74 -121Q42 -184 42 -270Q42 -354 74 -418Q106 -481 164 -517Q222 -553 301 -553Q352 -553 398 -536Q444 -520 478 -486Q513 -452 533 -400Q553 -348 553 -277V-236H102V-325H487L424 -300Q424 -345 410 -378Q396 -412 369 -430Q342 -449 302 -449Q261 -449 233 -430Q205 -411 190 -379Q176 -347 176 -308V-246Q176 -196 192 -162Q209 -128 240 -110Q270 -93 311 -93Q338 -93 360 -101Q382 -108 398 -124Q414 -139 422 -161L545 -137Q532 -92 500 -59Q467 -26 419 -8Q371 11 309 11Z",
  ],
  c: [
    585,
    "M305 11Q224 11 165 -24Q106 -60 74 -123Q42 -186 42 -270Q42 -355 74 -419Q106 -482 165 -517Q224 -553 305 -553Q352 -553 392 -541Q432 -528 463 -506Q494 -483 514 -451Q535 -418 544 -377L418 -352Q413 -373 403 -390Q393 -408 379 -420Q365 -432 347 -438Q328 -445 306 -445Q264 -445 236 -422Q208 -400 193 -360Q179 -321 179 -271Q179 -221 193 -182Q208 -143 236 -120Q264 -97 306 -97Q329 -97 347 -104Q366 -110 380 -123Q395 -136 405 -154Q414 -171 419 -193L545 -168Q536 -127 516 -94Q495 -61 464 -37Q433 -14 392 -1Q352 11 305 11Z",
  ],
  h: [
    616,
    "M200 -318V0H65V-728H198V-410H185Q208 -480 252 -516Q296 -553 364 -553Q420 -553 462 -528Q504 -504 528 -458Q551 -412 551 -347V0H416V-325Q416 -379 388 -409Q361 -439 312 -439Q280 -439 254 -425Q229 -411 215 -384Q200 -357 200 -318Z",
  ],
};
const NAME = "UniBench";
const [CAP, TRACK] = [728, -30];
/** Where each letter starts, in thousandths of an em; the last is the end. */
const STARTS = [...NAME].reduce(
  (at, l) => [...at, at.at(-1) + LETTERS[l][0] + TRACK],
  [0],
);

/* ---- Movement ------------------------------------------------------------ */
/* A tile lights white-hot and cools to ember; the picked one stays hot. The
   order is the pen's. With reduced motion the finished drawing stands. */
const COOL = 0.26;
const BEAT = 0.11;
const lights = (hot, ink) =>
  `@keyframes on{0%{opacity:0;fill:${hot}}1%{opacity:1;fill:${hot}}100%{opacity:1;fill:${ink}}}`;
const still =
  "@media(prefers-reduced-motion:reduce){*{animation:none!important}}";
const drawing = (box, body, css = "", label = "UniBench") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(n).join(" ")}" role="img" aria-label="${label}">${css && `<style>${css}${still}</style>`}${body}</svg>\n`;
const rect = (x, y, fill, more = "", side = TILE) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(side)}" height="${n(side)}" fill="${fill}" shape-rendering="crispEdges"${more}/>`;
const ground = ([x, y, w, h], ink = INK.ground) =>
  `<path fill="${ink}" d="M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z"/>`;
const last = LIT.length - 1;
const mark = ({ tile, picked }, more = () => "") =>
  LIT.map(([x, y], i) =>
    rect(x * STEP, y * STEP, i === last ? picked : tile, more(i)),
  ).join("");
const delay = (seconds, name = "on", rest = "") =>
  ` style="animation:${name} ${rest || `${COOL}s linear`} ${n(seconds)}s both"`;

/* The app icon's square, as the 512 px file has it: the mark on the ground,
   with the two unlit places faintly there. The bare mark has neither. */
const APP = [-5.8, -5.8, 25.6, 25.6];
const TRIM = [0, 0, MARK, MARK];
const plate =
  ground(APP) +
  UNLIT.map(([x, y]) => rect(x * STEP, y * STEP, INK.unlit)).join("");

/** The tiles light, one after the other, and stay lit. */
const START = 0.2;
const reveal = (box, back = "") =>
  drawing(
    box,
    back + mark(INK, (i) => delay(START + i * BEAT, i === last ? "hot" : "on")),
    lights(INK.picked, INK.tile) +
      "@keyframes hot{0%{opacity:0}1%{opacity:1}100%{opacity:1}}",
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
    back +
      mark(
        INK,
        (i) =>
          ` style="animation:${i === last ? "hot" : "on"} ${n(LOOP)}s linear ${n(i * BEAT - LOOP)}s infinite"`,
      ),
    wave("on", INK.tile) + wave("hot", INK.picked),
    "Loading",
  );
};

/* ---- The logo: the mark, half its width, and the name -------------------- */
const SIZE = ((MARK * 2) / 3 / CAP) * 1000;
const BASE = MARK - (MARK - (SIZE * CAP) / 1000) / 2;
const NAME_W = ((STARTS.at(-1) - TRACK) / 1000) * SIZE;
const NAME_AT = MARK * 1.5;
const LOGO = [0, 0, NAME_AT + NAME_W, MARK];
const name = (x, y, ink, more = () => "") =>
  [...NAME]
    .map((l, i) => {
      const path = `<path fill="${ink}" transform="translate(${n(x + (STARTS[i] / 1000) * SIZE)} ${n(y)}) scale(${n(SIZE / 1000)})" d="${LETTERS[l][1]}"/>`;
      return more(i) ? `<g${more(i)}>${path}</g>` : path;
    })
    .join("");
const WHITE = "#faf7f4";
const logo = (inks, ink, back = "", box = LOGO) =>
  drawing(box, back + mark(inks) + name(NAME_AT, BASE, ink));
const room = (by, [x, y, w, h] = LOGO) => [
  x - by,
  y - by,
  w + by * 2,
  h + by * 2,
];
const STACK_W = NAME_W;
const stacked = (inks, ink) =>
  drawing(
    [0, 0, STACK_W, MARK * 2 + MARK * 1.05],
    `<g transform="translate(${n((STACK_W - MARK * 2) / 2)} 0) scale(2)">${mark(inks)}</g>${name(0, MARK * 3, ink)}`,
  );
/** The tiles light, then the name comes up letter by letter. */
const NAMED = START + LIT.length * BEAT;
const EACH = 0.045;
const naming = (box, back = "") =>
  drawing(
    box,
    back +
      mark(INK, (i) => delay(START + i * BEAT, i === last ? "hot" : "on")) +
      name(NAME_AT, BASE, WHITE, (i) =>
        delay(NAMED + i * EACH, "rise", "0.7s cubic-bezier(0.23,1,0.32,1)"),
      ),
    lights(INK.picked, INK.tile) +
      "@keyframes hot{0%{opacity:0}1%{opacity:1}100%{opacity:1}}" +
      "@keyframes rise{0%{opacity:0;transform:translateY(3.2px)}100%{opacity:1;transform:none}}",
  );

/* ---- The icon set: five points by five, 24 units --------------------------- */
/* X is ember, O the one white-hot point. The gap has none: nothing is there. */
const point = (x, y, fill, more = "") =>
  `<circle cx="${n(x * STEP + TILE / 2)}" cy="${n(y * STEP + TILE / 2)}" r="2.05" fill="${fill}"${more}/>`;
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
  report: (a, b) =>
    Math.atan2(a[1] - 2, a[0] - 2) - Math.atan2(b[1] - 2, b[0] - 2),
  gap: (a, b) =>
    Math.atan2(a[1] - 2, a[0] - 2) - Math.atan2(b[1] - 2, b[0] - 2),
  search: (a, b) =>
    Math.atan2(a[1] - 1.4, a[0] - 1.4) - Math.atan2(b[1] - 1.4, b[0] - 1.4),
  check: (a, b) => a[0] - b[0],
  coding: (a, b) => a[1] - b[1] || a[0] - b[0],
  new: (a, b) =>
    Math.hypot(b[0] - 2, b[1] - 2) - Math.hypot(a[0] - 2, a[1] - 2),
};
const tilesOf = (rows) =>
  rows.flatMap((row, y) =>
    [...row].flatMap((c, x) => (c === "." ? [] : [[x, y, c === "O"]])),
  );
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
        point(
          x,
          y,
          hot ? INK.picked : INK.tile,
          moves
            ? ` style="animation:${hot ? "hot" : "on"} ${ICON_LOOP}s linear ${n(i * beat)}s infinite both"`
            : "",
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
        .map(
          (id, i) =>
            `<svg x="${(i % 6) * pitch + 8}" y="${Math.floor(i / 6) * pitch + 8}" width="24" height="24" viewBox="0 0 24 24">${icon(
              id,
              moves,
            )
              .replace(/^<svg[^>]*>|<\/svg>\n$/g, "")
              .replace(/<style>.*?<\/style>/, "")}</svg>`,
        )
        .join(""),
    moves
      ? icon("score", true)
          .match(/<style>(.*?)<\/style>/)[1]
          .replace(still, "")
      : "",
    "The UniBench icon set",
  );
};

/* ---- Lottie: the same two movements for apps ------------------------------- */
const rgb = (hex) =>
  [1, 3, 5].map(
    (i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1e4) / 1e4,
  );
const FPS = 60;
const lottie = (title, seconds, frames) => ({
  v: "5.7.0",
  fr: FPS,
  ip: 0,
  op: Math.round(seconds * FPS),
  w: 512,
  h: 512,
  nm: title,
  ddd: 0,
  assets: [],
  layers: LIT.map(([x, y], i) => {
    const { colour, opacity } = frames(i);
    const keys = (list) =>
      list.length === 1
        ? { a: 0, k: list[0][1] }
        : {
            a: 1,
            k: list.map(([t, s, hold]) => ({
              t: Math.round(t * FPS),
              s: [s].flat(),
              ...(hold
                ? { h: 1 }
                : { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }),
            })),
          };
    const unit = 24;
    const start = (512 - MARK * unit) / 2;
    return {
      ddd: 0,
      ind: i + 1,
      ty: 4,
      nm: `tile ${i + 1}`,
      sr: 1,
      ao: 0,
      bm: 0,
      ip: 0,
      op: Math.round(seconds * FPS),
      st: 0,
      ks: {
        o: keys(opacity),
        r: { a: 0, k: 0 },
        p: {
          a: 0,
          k: [
            start + (x * STEP + TILE / 2) * unit,
            start + (y * STEP + TILE / 2) * unit,
            0,
          ],
        },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [
        {
          ty: "gr",
          nm: "tile",
          it: [
            {
              ty: "rc",
              d: 1,
              s: { a: 0, k: [TILE * unit, TILE * unit] },
              p: { a: 0, k: [0, 0] },
              r: { a: 0, k: 0 },
            },
            {
              ty: "fl",
              c: keys(
                colour.map(([t, hex, hold]) => [t, [...rgb(hex), 1], hold]),
              ),
              o: { a: 0, k: 100 },
              r: 1,
            },
            {
              ty: "tr",
              p: { a: 0, k: [0, 0] },
              a: { a: 0, k: [0, 0] },
              s: { a: 0, k: [100, 100] },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
          ],
        },
      ],
    };
  }),
});
const REVEAL_FOR = 2.4;
const lottieReveal = lottie("UniBench icon, reveal", REVEAL_FOR, (i) => {
  const on = START + i * BEAT;
  return {
    opacity: [
      [0, 0, true],
      [on, 100, true],
    ],
    colour:
      i === last
        ? [[0, INK.picked]]
        : [
            [0, INK.picked, true],
            [on, INK.picked],
            [on + COOL, INK.tile, true],
          ],
  };
});
const lottieLoading = lottie("UniBench icon, loading", LOOP, (i) => {
  const [on, ink] = [i * BEAT, i === last ? INK.picked : INK.tile];
  // Tile i is what tile 0 was i beats ago, so the seam falls between keys.
  const life = [
    [0, INK.picked],
    [COOL, ink],
    [LOOP / 2, ink],
    [LOOP / 2 + COOL, INK.unlit],
    [LOOP, INK.unlit],
  ];
  const start = i ? [[0, INK.unlit, true]] : [];
  return {
    opacity: [[0, 100]],
    colour: [
      ...start,
      ...life.map(([t, hex]) => [t + on, hex]).filter(([t]) => t <= LOOP),
    ],
  };
});

/* ---- Colours, read from the site's own tokens ------------------------------ */
const tokens = readFileSync(join(root, "src/cosmic/tokens.css"), "utf8");
const token = (id) => tokens.match(new RegExp(`--${id}:\\s*(#[0-9a-f]{6})`))[1];
export const COLOURS = [
  ["ground", token("bg"), "The page. Always dark."],
  ["surface", token("surface-raised"), "A plate that lies on the page."],
  [
    "ember",
    token("ember"),
    "The company colour: the tiles, the bars, the one main button.",
  ],
  ["flare", token("flare"), "Ember's hotter end, in the light round a mark."],
  ["hot", token("hot"), "White heat: the one tile that counts."],
  [
    "cream",
    token("lock"),
    "Only for focus: the ring round what the keyboard is on.",
  ],
  ["text", token("text-strong"), "Headlines and names."],
  ["muted", token("muted"), "Second-rank text."],
  ["quiet", token("subtle"), "The headline's second line, and small notes."],
  ["ember-on-light", ON_LIGHT.tile, "The mark's tiles on white or paper."],
  [
    "hot-on-light",
    ON_LIGHT.picked,
    "The mark's picked tile on white or paper.",
  ],
];

const HERE = "company";
const SMALL = [
  [16, 1],
  [32, 2],
  [48, 3],
  [64, 4],
  [96, 6],
];
const LARGE = [
  [128, 6],
  [180, 8],
  [192, 7],
  [256, 12],
  [512, 20],
  [1024, 40],
];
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
  ...Object.fromEntries(
    [...SMALL, ...LARGE].map(([size, unit]) => [
      `${HERE}/icon/unibench-icon-${size}.png`,
      png(size, unit),
    ]),
  ),
  [`${HERE}/icon/favicon.ico`]: ico(SMALL.slice(0, 3)),
  [`${HERE}/icon/unibench-mark.svg`]: drawing(TRIM, mark(INK)),
  [`${HERE}/icon/unibench-mark-on-light.svg`]: drawing(TRIM, mark(ON_LIGHT)),
  [`${HERE}/icon/unibench-mark-black.svg`]: drawing(TRIM, mark(one("#000000"))),
  [`${HERE}/icon/unibench-mark-white.svg`]: drawing(TRIM, mark(one("#ffffff"))),
  [`${HERE}/logo/unibench-logo.svg`]: logo(INK, WHITE),
  [`${HERE}/logo/unibench-logo-on-light.svg`]: logo(ON_LIGHT, "#16100c"),
  [`${HERE}/logo/unibench-logo-on-ground.svg`]: logo(
    INK,
    WHITE,
    ground(room(MARK / 2)),
    room(MARK / 2),
  ),
  [`${HERE}/logo/unibench-logo-stacked.svg`]: stacked(INK, WHITE),
  [`${HERE}/logo/unibench-logo-stacked-on-light.svg`]: stacked(
    ON_LIGHT,
    "#16100c",
  ),
  [`${HERE}/animation/unibench-icon-reveal.svg`]: reveal(APP, plate),
  [`${HERE}/animation/unibench-mark-reveal.svg`]: reveal(TRIM),
  [`${HERE}/animation/unibench-icon-loading.svg`]: loading(APP, plate),
  [`${HERE}/animation/unibench-mark-loading.svg`]: loading(TRIM),
  [`${HERE}/animation/unibench-logo-reveal.svg`]: naming(
    room(10),
    ground(room(10)),
  ),
  [`${HERE}/animation/unibench-icon-reveal.lottie.json`]: `${JSON.stringify(lottieReveal)}\n`,
  [`${HERE}/animation/unibench-icon-loading.lottie.json`]: `${JSON.stringify(lottieLoading)}\n`,
  ...Object.fromEntries(
    names.flatMap((id) => [
      [`${HERE}/icon-set/${id}.svg`, icon(id, false)],
      [`${HERE}/icon-set/animated/${id}.svg`, icon(id, true)],
    ]),
  ),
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
  const ffmpeg = (...args) =>
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
  const show = async (svg, width, height, back = "transparent") => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(
      `<body style="margin:0;background:${back}">${svg.replace("<svg ", `<svg style="display:block;width:${width}px;height:${height}px" `)}</body>`,
    );
    return page;
  };
  const still = async (from, to, width, height) => {
    const page = await show(read(from), width, height);
    await page.screenshot({ path: join(root, HERE, to), omitBackground: true });
    await page.close();
  };
  for (const id of ["mark", "mark-on-light", "mark-black", "mark-white"])
    await still(
      `icon/unibench-${id}.svg`,
      `icon/unibench-${id}-1120.png`,
      1120,
      1120,
    );
  const wide = (svg, height) =>
    Math.round(
      (height * svg.match(/viewBox="([^"]+)"/)[1].split(" ")[2]) /
        svg.match(/viewBox="([^"]+)"/)[1].split(" ")[3],
    );
  for (const id of [
    "logo",
    "logo-on-light",
    "logo-on-ground",
    "logo-stacked",
    "logo-stacked-on-light",
  ]) {
    const high = id.includes("stacked") ? 1008 : 336;
    await still(
      `logo/unibench-${id}.svg`,
      `logo/unibench-${id}.png`,
      wide(read(`logo/unibench-${id}.svg`), high),
      high,
    );
  }
  /** Steps every animation in the drawing to a moment and takes its picture. */
  const shoot = async (from, seconds, fps, width, height, clear) => {
    const page = await show(read(from), width, height);
    const folder = mkdtempSync(join(work, "film-"));
    const count = Math.round(seconds * fps);
    for (let i = 0; i < count; i += 1) {
      await page.evaluate((t) => {
        for (const a of document.getAnimations()) {
          a.pause();
          a.currentTime = t * 1000;
        }
      }, i / fps);
      await page.screenshot({
        path: join(folder, `${String(i).padStart(4, "0")}.png`),
        omitBackground: clear,
      });
    }
    await page.close();
    return folder;
  };
  const gif = (folder, fps, to, hold = 0) =>
    ffmpeg(
      "-framerate",
      String(fps),
      "-i",
      join(folder, "%04d.png"),
      "-filter_complex",
      `${hold ? `tpad=stop_mode=clone:stop_duration=${hold},` : ""}split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none`,
      "-loop",
      "0",
      join(root, HERE, to),
    );
  const mp4 = (folder, fps, to, hold = 0) =>
    ffmpeg(
      "-framerate",
      String(fps),
      "-i",
      join(folder, "%04d.png"),
      "-vf",
      `${hold ? `tpad=stop_mode=clone:stop_duration=${hold},` : ""}scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
      "-c:v",
      "libx264",
      "-crf",
      "16",
      "-preset",
      "slow",
      "-colorspace",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-movflags",
      "+faststart",
      join(root, HERE, to),
    );
  const webm = (folder, fps, to) =>
    ffmpeg(
      "-framerate",
      String(fps),
      "-i",
      join(folder, "%04d.png"),
      "-c:v",
      "libvpx-vp9",
      "-pix_fmt",
      "yuva420p",
      "-crf",
      "20",
      "-b:v",
      "0",
      join(root, HERE, to),
    );
  const jobs = [
    async () => {
      const at = await shoot(
        "animation/unibench-icon-reveal.svg",
        1.4,
        50,
        512,
        512,
      );
      gif(at, 50, "animation/unibench-icon-reveal.gif", 2);
      const big = await shoot(
        "animation/unibench-icon-reveal.svg",
        1.4,
        60,
        1024,
        1024,
      );
      mp4(big, 60, "animation/unibench-icon-reveal.mp4", 1.1);
    },
    async () => {
      const at = await shoot(
        "animation/unibench-icon-loading.svg",
        LOOP,
        50,
        512,
        512,
      );
      gif(at, 50, "animation/unibench-icon-loading.gif");
      webm(
        await shoot(
          "animation/unibench-mark-loading.svg",
          LOOP,
          60,
          560,
          560,
          true,
        ),
        60,
        "animation/unibench-mark-loading.webm",
      );
      webm(
        await shoot(
          "animation/unibench-mark-reveal.svg",
          1.4,
          60,
          560,
          560,
          true,
        ),
        60,
        "animation/unibench-mark-reveal.webm",
      );
    },
    async () => {
      const svg = read("animation/unibench-logo-reveal.svg");
      const w = Math.round(wide(svg, 224) / 2) * 2;
      gif(
        await shoot("animation/unibench-logo-reveal.svg", 2.6, 50, w, 224),
        50,
        "animation/unibench-logo-reveal.gif",
        1.6,
      );
      const W = Math.round(wide(svg, 448) / 2) * 2;
      mp4(
        await shoot("animation/unibench-logo-reveal.svg", 2.6, 60, W, 448),
        60,
        "animation/unibench-logo-reveal.mp4",
        1,
      );
    },
    async () =>
      gif(
        await shoot("icon-set/animated/sheet.svg", ICON_LOOP, 25, 1200, 400),
        25,
        "icon-set/animated/sheet.gif",
      ),
  ];
  await Promise.all(jobs.map((job) => job()));
  // The pages in company/style and company/social, printed as pictures.
  for (const [from, to, width, height] of [
    [
      "social/cards.html#share",
      "social/unibench-share-1200x630.png",
      1200,
      630,
    ],
    [
      "social/cards.html#banner",
      "social/unibench-banner-1500x500.png",
      1500,
      500,
    ],
    ["style/style-sheet.html", "style/style-sheet.png", 1600, 1100],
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
