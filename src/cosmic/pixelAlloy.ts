/*
 * Orange numbers in pixel alloy: every digit is laid from small square
 * plates, all cut from one piece of metal. The light falls from above, turns
 * dark at the middle and comes back below, as it does on a polished bar;
 * each plate has a lit edge and a shaded one. No plate shines past its own
 * edge. Pure functions; PixelNumber.tsx and the story's player draw with them.
 */

/** Twelve rows a digit, two plates a stroke, the corners stepped. */
const O = "######";
const FACES: Record<string, readonly string[]> = {
  "0": [
    ` ${O} `,
    "########",
    ...Array(8).fill("##    ##"),
    "########",
    ` ${O} `,
  ],
  "1": ["  ##", " ###", "####", ...Array(9).fill("  ##")],
  "2": [
    ` ${O} `,
    "########",
    "##    ##",
    "      ##",
    "      ##",
    " #######",
    "####### ",
    "##      ",
    "##      ",
    "##      ",
    "########",
    "########",
  ],
  "3": [
    ` ${O} `,
    "########",
    "##    ##",
    "      ##",
    "      ##",
    "  ##### ",
    "  ##### ",
    "      ##",
    "      ##",
    "##    ##",
    "########",
    ` ${O} `,
  ],
  "4": [
    ...Array(5).fill("##    ##"),
    "########",
    " #######",
    ...Array(5).fill("      ##"),
  ],
  "5": [
    "########",
    "########",
    "##      ",
    "##      ",
    "####### ",
    "########",
    "      ##",
    "      ##",
    "      ##",
    "##    ##",
    "########",
    ` ${O} `,
  ],
  "6": [
    ` ${O} `,
    "########",
    "##    ##",
    "##      ",
    "##      ",
    "####### ",
    "########",
    "##    ##",
    "##    ##",
    "##    ##",
    "########",
    ` ${O} `,
  ],
  "7": [
    "########",
    "########",
    "      ##",
    "      ##",
    "     ###",
    "     ## ",
    "    ### ",
    "    ##  ",
    "   ###  ",
    "   ##   ",
    "   ##   ",
    "   ##   ",
  ],
  "8": [
    ` ${O} `,
    "########",
    "##    ##",
    "##    ##",
    "##    ##",
    ` ${O} `,
    ` ${O} `,
    "##    ##",
    "##    ##",
    "##    ##",
    "########",
    ` ${O} `,
  ],
  "%": [
    "###    ##",
    "###   ## ",
    "###   ## ",
    "     ##  ",
    "     ##  ",
    "    ##   ",
    "    ##   ",
    "   ##    ",
    "   ##    ",
    "  ##  ###",
    "  ##  ###",
    " ##   ###",
  ],
  $: [
    "   ##   ",
    ` ${O} `,
    "########",
    "## ##   ",
    "## ##   ",
    "####### ",
    " #######",
    "   ## ##",
    "   ## ##",
    "########",
    ` ${O} `,
    "   ##   ",
  ],
  ".": [...Array(10).fill(""), "##", "##"],
  ",": [...Array(10).fill(""), "##", "##", " #", "# "],
  "+": ["", "", "", "  ##  ", "  ##  ", O, O, "  ##  ", "  ##  "],
  "-": ["", "", "", "", "", "#####", "#####"],
  "/": [
    "    ##",
    "    ##",
    "    ##",
    "   ## ",
    "   ## ",
    "  ##  ",
    "  ##  ",
    " ##   ",
    " ##   ",
    "##    ",
    "##    ",
    "##    ",
  ],
  "×": [
    ...["", "", "", ""],
    "##    ##",
    "###  ###",
    " ###### ",
    "  ####  ",
    "  ####  ",
    " ###### ",
    "###  ###",
    "##    ##",
  ],
  " ": ["    "],
};
FACES["9"] = [...FACES["6"]]
  .reverse()
  .map((row) => [...row].reverse().join(""));
FACES["−"] = FACES["-"];
export const ROWS = 12;
/** What a comma takes below the line. */
export const DROP = 2;

export interface Plates {
  /** Column and row of each plate, from the top left. */
  at: readonly (readonly [number, number])[];
  w: number;
  h: number;
}
const known = new Map<string, Plates | null>();
/** The plates that spell `text`, or null when a sign is not in the set. */
export function plates(text: string): Plates | null {
  const had = known.get(text);
  if (had !== undefined) return had;
  const at: [number, number][] = [];
  let left = 0;
  let whole = text.length > 0;
  for (const sign of text) {
    const face = FACES[sign];
    if (!face) {
      whole = false;
      break;
    }
    face.forEach((row, y) =>
      [...row].forEach((bit, x) => {
        if (bit === "#") at.push([left + x, y]);
      }),
    );
    left += Math.max(...face.map((row) => row.length)) + 2;
  }
  const made = whole
    ? { at, w: left - 2, h: text.includes(",") ? ROWS + DROP : ROWS }
    : null;
  if (known.size > 300) known.clear();
  known.set(text, made);
  return made;
}

type Rgb = readonly [number, number, number];
/** The bar's own light, from top to foot. */
const METAL: readonly (readonly [number, Rgb])[] = [
  [0, [255, 206, 150]],
  [0.16, [255, 160, 82]],
  [0.44, [255, 122, 26]],
  [0.5, [214, 84, 12]],
  [0.52, [168, 62, 10]],
  [0.74, [236, 102, 20]],
  [1, [255, 158, 80]],
];
const HOT: Rgb = [255, 244, 226];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = ([r, g, b]: Rgb) =>
  `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
const metal = (v: number): Rgb => {
  const i = METAL.findIndex(([stop]) => stop >= v);
  if (i <= 0) return METAL[i ? METAL.length - 1 : 0][1];
  const [[from, a], [to, b]] = [METAL[i - 1], METAL[i]];
  return mix(a, b, (v - from) / (to - from));
};
/** The colour of a plate `u` across and `v` down its number. */
export const alloyAt = (u: number, v: number, seed: number) => {
  const own = metal(
    Math.min(1, Math.max(0, v + 0.05 * Math.sin(u * 7))) +
      (grain(seed) - 0.5) * 0.07,
  );
  return `#${own.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;
};
const SHADES = 64;
const GLINTS = 8;
const TABLE = Array.from({ length: SHADES + 1 }, (_, v) =>
  Array.from({ length: GLINTS + 1 }, (_, g) =>
    css(mix(metal(v / SHADES), HOT, (g / GLINTS) * 0.92)),
  ),
);
/** The same small number for the same plate, 0 to 1. */
export const grain = (i: number) => {
  const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return x - Math.floor(x);
};

/** Where the passing glint starts and ends; outside, no plate catches it. */
export const GLINT = [-0.2, 1.5] as const;

/**
 * One plate, its middle at x, y. `u` and `v` say how far across and down the
 * whole number it lies; `glint` is where the passing light stands.
 */
export function plate(
  ink: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: number,
  hair: number,
  u: number,
  v: number,
  seed: number,
  glint: number,
) {
  const lean = Math.abs(u + v * 0.3 - glint);
  const catches = Math.max(0, 1 - lean / 0.09);
  const shade = v + 0.05 * Math.sin(u * 7) + (grain(seed) - 0.5) * 0.07;
  const row = Math.round(Math.min(1, Math.max(0, shade)) * SHADES);
  const [left, top] = [x - side / 2, y - side / 2];
  ink.fillStyle = TABLE[row][Math.round(catches * GLINTS)];
  ink.fillRect(left, top, side, side);
  if (side < hair * 5) return;
  const edge = Math.max(hair, side * 0.1);
  ink.fillStyle = "rgba(255, 244, 226, 0.42)";
  ink.fillRect(left, top, side, edge);
  ink.fillRect(left, top + edge, edge, side - edge);
  ink.fillStyle = "rgba(46, 12, 0, 0.42)";
  ink.fillRect(left + edge, top + side - edge, side - edge, edge);
  ink.fillRect(left + side - edge, top + edge, edge, side - edge * 2);
}
