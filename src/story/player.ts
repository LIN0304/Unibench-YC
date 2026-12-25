/*
 * The drawing loop behind a simple page. It reads how far the reader has
 * scrolled, puts every mark where it is on its way between two pictures,
 * plays the picture's own scene once it has arrived, and then rests. It draws
 * nothing while nothing moves, is out of sight or in a hidden tab, and a page
 * left alone slows to a stop.
 */
import { EMBER_RAMP, GROUND, LINE_MARK, LOCK, MISSING } from "../lib/inks";
import { prefersReducedMotion } from "../lib/motion";
import { traceHex } from "../space/comb";
import { pacer } from "../space/pace";
import { ring } from "./figures";
import type { Figure } from "./figures";
import { MARK_AT, MARK_TILE, clamp, ease, flight, hash, mark } from "./flight";
import type { Spot, Spots, Way } from "./flight";
import { createSolids } from "./solid";
import type { Solids } from "./solid";
import type { Cell, StoryStep } from "./types";

/**
 * Between two steps the reader scrolls one stage height. The words leave
 * within the first part of it and come in the last, each standing still while
 * it fades: a step's frame is pinned this much before and after its turn.
 */
export const LEAVE = 0.3;
export const COME = 0.34;
/** This near its place a step has all its words, and its picture stands. */
const STANDS = 0.06;
export const early = (i: number) => (i ? COME : 0);
/** Where in the travel between two steps the marks move. */
const travel = (p: number) => clamp((p - 0.08) / 0.84);

const FIRST_MS = 1100;
const NEXT_MS = 950;
const CHANGE_MS = 750;
/** A light passes over a resting picture this often. */
const SHINE_EVERY_MS = 6500;
const SHINE_MS = 1300;
/** What turns by itself does so this long after the reader's last move. */
const AWAKE_MS = 30_000;
/** The reader's own standpoint sways for less long. */
const SWAY_MS = 7000;
const SLOWING_MS = 2500;
/** How far around the pointer the marks swell. */
const LENS = 130;

/** What the loop draws; always the newest, without restarting it. */
export interface Film {
  figures: Figure[];
  /** Where each step's picture begins: the wall stays dim before that. */
  quiet: { x: number; y: number }[];
  /** How much larger than its own px a figure is drawn. */
  zoom: number;
  steps: StoryStep[];
  cells: Cell[];
  /** The marks a pointed-at name speaks for; the others step back. */
  lit: Set<number> | null;
  onStep: (index: number) => void;
}

/** Marks that travel in: from where, in which colours. */
interface Entry {
  way: Way;
  start: number;
  ms: number;
  spots: Spots;
  inks: string[];
  /** What they were: 0 a cell, 1 a dot. */
  form: number;
  /** Marks the next picture has no use for; they fade on the way. */
  spare: { spots: Spots; inks: string[] };
}

/** Where the last page left its marks: the next page starts from there. */
let left: { spots: Spots; inks: string[]; form: number } | null = null;

/** One 3D canvas for all these pages; the next one takes it over. */
let spare: { canvas: HTMLCanvasElement; solids: Solids | null } | null = null;
let clearing = 0;
const SPARE_MS = 20_000;
function borrow() {
  window.clearTimeout(clearing);
  if (!spare) {
    const canvas = document.createElement("canvas");
    let solids: Solids | null = null;
    try {
      solids = createSolids(canvas);
    } catch {
      // The marks are drawn flat instead.
    }
    spare = { canvas, solids };
  }
  return spare;
}
function giveBack() {
  spare?.canvas.remove();
  clearing = window.setTimeout(() => {
    spare?.solids?.dispose();
    spare = null;
  }, SPARE_MS);
}

/** Twelve points round a cell: how far out each is, for a dot of radius 1. */
const CORNERED = 1.1;
const EDGE = Array.from({ length: 12 }, (_, i) => {
  const turn = (i * Math.PI) / 6;
  return {
    x: Math.cos(turn),
    y: Math.sin(turn),
    cell: (i % 2 ? Math.sqrt(3) / 2 : 1) * CORNERED,
  };
});
/**
 * One mark, `w` by `h`: a honeycomb cell at 0, a dot at 1, and anything
 * between while it turns from one into the other.
 */
function trace(
  ink: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  round: number,
) {
  ink.beginPath();
  if (round > 0.98) ink.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (round < 0.02 && w === h) traceHex(ink, x, y, h / 2);
  else {
    for (const { x: u, y: v, cell } of EDGE) {
      const far = cell * (2 / Math.sqrt(3) / CORNERED);
      const r = far + (1 - far) * round;
      ink.lineTo(x + (u * r * w) / 2, y + (v * r * h) / 2);
    }
    ink.closePath();
  }
}

const FORMS = { tile: -1, cell: 0, dot: 1 } as const;

/** Starts from the marks of `old`, shared out over n new ones. */
function enter(
  old: { spots: Spots; inks: string[]; form: number },
  n: number,
  way: Way,
  start: number,
  ms: number,
): Entry {
  const seen = old.inks.flatMap((_, i) =>
    old.spots[i * 4 + 3] > 0.02 && old.spots[i * 4 + 2] > 0.4 ? [i] : [],
  );
  const take = (from: number, many: number) => {
    const spots = new Float32Array(many * 4);
    const inks: string[] = [];
    for (let i = 0; i < many; i += 1) {
      const k = seen[(from + i) % seen.length];
      spots.set(old.spots.subarray(k * 4, k * 4 + 4), i * 4);
      // More new marks than old: the others appear on the way.
      if (from + i >= seen.length) spots[i * 4 + 3] = 0;
      inks.push(old.inks[k]);
    }
    return { spots, inks };
  };
  const spare = n ? Math.max(0, seen.length - n) : 0;
  return {
    way,
    start,
    ms,
    form: old.form,
    ...take(0, n),
    spare: take(n, spare),
  };
}

/** A crack through a cell, from top to foot, as far as it has run. */
function crack(
  ink: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: number,
  open: number,
) {
  const teeth = [
    [0.56, -0.02],
    [0.4, 0.28],
    [0.62, 0.5],
    [0.38, 0.76],
    [0.5, 1.02],
  ];
  ink.save();
  ink.beginPath();
  traceHex(ink, x, y, side / 2 + 1);
  ink.clip();
  ink.beginPath();
  ink.rect(x - side, y - side, side * 2, side * (0.5 + open));
  ink.clip();
  ink.strokeStyle = GROUND;
  ink.lineWidth = Math.max(2.4, side * 0.15);
  ink.lineJoin = "miter";
  ink.beginPath();
  for (const [u, v] of teeth)
    ink.lineTo(x + side * (u - 0.5), y + side * (v - 0.5));
  ink.stroke();
  ink.restore();
}

export function play(
  root: HTMLElement,
  /** What a figure draws under its marks, and over them. */
  paper: HTMLCanvasElement,
  glass: HTMLCanvasElement,
  film: { current: Film },
) {
  const under = paper.getContext("2d");
  const over = glass.getContext("2d");
  const { canvas, solids } = borrow();
  if (solids) glass.before(canvas);
  let frame = 0;
  let timer = 0;
  let seen = true;
  let at = -1;
  let before = 0;
  let drawnFor: unknown[] = [];
  let moved = false;
  let entry: Entry | null = null;
  let shineAt = -1;
  let lastSettled = -1;
  /** What turning pictures go by: it slows down when the reader is away. */
  let seconds = 0;
  let swayed = 0;
  let stirred = performance.now();
  /** When each step's own scene began, for the steps as they are now. */
  let began: (number | undefined)[] = [];
  let told: StoryStep[] | null = null;
  let spots: Spots = new Float32Array(0);
  let base: Spots = new Float32Array(0);
  let inks: string[] = [];
  let form = 0;
  let before4: Spots = new Float32Array(0);
  const poses: Spots[] = [new Float32Array(0), new Float32Array(0)];
  const q: Spot = {
    x: 0,
    y: 0,
    side: 0,
    alpha: 0,
    wide: 1,
    high: 1,
    tile: 0,
    near: 0,
    spin: 0,
  };
  const pointer = { x: 0, y: 0, fx: 0, fy: 0, on: false, power: 0 };
  const lean = { x: 0, y: 0 };
  let waves: { x: number; y: number; start: number }[] = [];

  const pixels = pacer();
  const tick = (now: number) => {
    frame = 0;
    const { figures, zoom, steps, cells, lit, onStep } = film.current;
    if (!under || !over || !figures.length || !seen) return;
    const still = prefersReducedMotion();
    const passed = Math.min(50, now - before) / 1000;
    before = now;
    pixels.frame(now);
    const sections = [...root.querySelectorAll<HTMLElement>(".story-step")];
    const box = paper.getBoundingClientRect();
    const tall = box.height || 1;
    const [W, H] = [box.width / zoom, tall / zoom];
    const room = { W, H };
    const n = cells.length;

    // How far each step has come up: 0 below the stage, 1 in place.
    const come = sections.map((s, i) =>
      clamp(1 - early(i) - (s.getBoundingClientRect().top - box.top) / tall),
    );
    let target = 0;
    come.forEach((c, i) => {
      if (i) target += c;
      const gone = 1 - clamp((come[i + 1] ?? 0) / LEAVE);
      const now = i ? clamp((c - 1 + COME) / (COME - STANDS)) * gone : gone;
      const value = now.toFixed(2);
      const part = sections[i];
      if (part.dataset.seen !== value) {
        part.dataset.seen = value;
        part.style.setProperty("--seen", value);
        part.toggleAttribute("data-on", now > 0.5);
      }
    });
    onStep(Math.round(target));

    const first = at < 0;
    if (still) at = Math.round(target);
    else if (first || Math.abs(target - at) < 0.001) at = target;
    else at += (target - at) * (1 - Math.exp(-passed * 13));

    // New marks come from the page before, or out of the company mark;
    // a picture that changes under the reader starts from where it stood.
    if (told !== steps) {
      const near = Math.min(steps.length - 1, Math.round(at));
      if (still) entry = null;
      else if (first || !inks.length) {
        if (left)
          entry = enter(left, n, steps[near].via ?? "fly", now, NEXT_MS);
        else {
          // The mark stands where the picture will, not under the words.
          const from = new Float32Array(n * 4);
          const { spots: rest } = figures[near];
          let middle = 0;
          for (let i = 0; i < n; i += 1) middle += rest[i * 4 + 1] / n;
          // Under a long list it still stands whole, not cut by the edge.
          middle = Math.min(middle, H - Math.min(W, H) * MARK_TILE * 1.5 - 20);
          for (let i = 0; i < n; i += 1) {
            from.set(mark(i, n, room), i * 4);
            from[i * 4 + 1] += middle - H * MARK_AT;
          }
          entry = {
            way: "burst",
            start: now,
            ms: FIRST_MS,
            spots: from,
            inks: cells.map((_, i) => EMBER_RAMP[i % 7 === 6 ? 0 : 2]),
            form: 1,
            spare: { spots: new Float32Array(0), inks: [] },
          };
        }
      } else entry = enter({ spots, inks, form }, n, "fly", now, CHANGE_MS);
      told = steps;
      began = [];
      left = null;
    }
    const e = entry ? clamp((now - entry.start) / entry.ms) : 1;
    // Names wait until the company mark has let its marks go.
    root.toggleAttribute("data-opening", entry?.way === "burst" && e < 0.62);
    if (e >= 1) entry = null;

    const from = Math.min(figures.length - 1, Math.floor(at));
    const to = Math.min(figures.length - 1, from + 1);
    const p = to === from ? 0 : travel(at - from);
    const near = p > 0.5 ? to : from;
    const pace = 1 - clamp((now - stirred - AWAKE_MS) / SLOWING_MS);
    seconds += passed * pace;

    // A scene plays once its step stands, and again after a far trip: a reader
    // who stops as the words arrive is not left before empty bars.
    figures.forEach((figure, i) => {
      if (!figure.scene) return;
      if (Math.abs(at - i) > 0.9) began[i] = undefined;
      const stands =
        Math.abs(target - i) <= STANDS + 0.005 && Math.abs(at - i) < 0.1;
      if (began[i] === undefined && stands && e > 0.7) began[i] = now;
    });
    // A light passes over each picture as it settles into place.
    const settled = e >= 1 && at === target ? Math.round(at) : lastSettled;
    if (settled !== lastSettled && !still && shineAt < 0) shineAt = now;
    lastSettled = settled;
    const played = (i: number) => {
      const { scene } = figures[i];
      if (still || !scene) return 1;
      const since = began[i];
      return since === undefined
        ? 0
        : clamp((now - since) / 1000 / scene.seconds);
    };
    [from, to].forEach((i) => {
      if (!figures[i].scene) return;
      const t = played(i);
      for (const label of sections[i]?.querySelectorAll<HTMLElement>(
        "[data-at]",
      ) ?? [])
        label.toggleAttribute("data-wait", t < Number(label.dataset.at));
    });

    // The pointer: a lens over the marks, and a lean for what turns.
    const reach = pointer.on && !still ? 1 : 0;
    const soft = 1 - Math.exp(-passed * 9);
    pointer.power += (reach - pointer.power) * soft;
    pointer.fx += (pointer.x - pointer.fx) * (1 - Math.exp(-passed * 16));
    pointer.fy += (pointer.y - pointer.fy) * (1 - Math.exp(-passed * 16));
    lean.x += (reach * ((pointer.x / W) * 2 - 1) - lean.x) * soft * 0.5;
    lean.y += (reach * ((pointer.y / H) * 2 - 1) - lean.y) * soft * 0.5;
    const settling =
      Math.abs(reach - pointer.power) > 0.01 ||
      (pointer.power > 0.01 &&
        Math.hypot(pointer.x - pointer.fx, pointer.y - pointer.fy) > 0.5);
    waves = still ? [] : waves.filter((w) => now - w.start < 1400);

    const shine = shineAt < 0 || still ? -1 : clamp((now - shineAt) / SHINE_MS);
    if (shine >= 1) shineAt = -1;
    // Where the reader stands sways a little, and rests when they do.
    const sway = still ? 0 : 1 - clamp((now - stirred - SWAY_MS) / SLOWING_MS);
    swayed += passed * ease(sway);
    const alive =
      !still &&
      [from, ...(p > 0 ? [to] : [])].some(
        (i) =>
          (pace > 0 && (figures[i].live || figures[i].alive)) || played(i) < 1,
      );
    const moving =
      at !== target ||
      e < 1 ||
      alive ||
      settling ||
      waves.length > 0 ||
      shine >= 0 ||
      (solids !== null && sway > 0);
    /** How far the whole page has moved: the wall behind lags after it. */
    const passedBy = still
      ? 0
      : (box.top - root.getBoundingClientRect().top) / zoom;
    const state = [at, figures, cells, lit, W, H, passedBy];
    // Once more after the last move, so nothing is left halfway.
    if (moving || moved || state.some((part, i) => part !== drawnFor[i])) {
      drawnFor = state;
      draw();
    }
    moved = moving;
    if (moving) frame = requestAnimationFrame(tick);
    else if (!still && pace > 0 && n > 60 && !timer)
      timer = window.setTimeout(() => {
        timer = 0;
        shineAt = performance.now();
        start();
      }, SHINE_EVERY_MS);

    function pose(i: number, into: 0 | 1): Spots {
      const { live, scene, spots: rest } = figures[i];
      const t = played(i);
      if (still || (!live && !(scene?.move && t < 1))) return rest;
      if (poses[into].length !== rest.length)
        poses[into] = new Float32Array(rest.length);
      poses[into].set(rest);
      live?.(seconds, poses[into], lean);
      if (t < 1) scene?.move?.(t, poses[into]);
      return poses[into];
    }

    function draw() {
      if (!under || !over) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1) * zoom;
      const [wide, high] = [Math.round(W * ratio), Math.round(H * ratio)];
      for (const ink of [under, over]) {
        const own = ink.canvas;
        if (own.width !== wide || own.height !== high) {
          own.width = wide;
          own.height = high;
        }
        ink.setTransform(ratio, 0, 0, ratio, 0, 0);
        ink.clearRect(0, 0, W, H);
      }

      const start = pose(from, 0);
      const end = to === from ? start : pose(to, 1);
      const fresh = spots.length !== n * 4;
      if (fresh) {
        spots = new Float32Array(n * 4);
        base = new Float32Array(n * 4);
      }
      before4 = spots.slice();
      const way = steps[to].via ?? "fly";
      const lens =
        pointer.power > 0.01 && figures[near].labels.length < n / 3
          ? pointer.power
          : 0;
      if (inks.length !== n || inks[0] !== cells[0]?.color)
        inks = cells.map((cell) => cell.color);

      const present = (i: number) =>
        (i === from ? 1 - clamp(p / 0.25) : clamp((p - 0.75) / 0.25)) *
        ease(clamp((e - 0.55) / 0.45));
      /** One mark, as a thing with weight or else flat on the glass. */
      const put = (
        x: number,
        y: number,
        w: number,
        h: number,
        form: number,
        color: string,
        alpha: number,
        hollow = false,
        near = 0,
        spinX = 0,
        spinY = 0,
      ) => {
        if (w <= 0.3 || h <= 0.3 || alpha < 0.02) return;
        if (solids)
          return solids.mark(
            ...[x, y, w, h, form],
            ...([color, alpha, !hollow, near, spinX, spinY] as const),
          );
        over.globalAlpha = alpha;
        over.fillStyle = over.strokeStyle = color;
        if (hollow) {
          over.lineWidth = Math.max(0.8, w * 0.12);
          trace(over, x, y, w - over.lineWidth, h - over.lineWidth, form);
          over.stroke();
          return;
        }
        if (form < 0) over.fillRect(x - w / 2, y - h / 2, w, h);
        else {
          trace(over, x, y, w, h, form);
          over.fill();
        }
      };
      const own = (i: number, part: "under" | "over") => {
        const shown = present(i);
        if (shown <= 0) return;
        const ink = part === "under" ? under! : over!;
        const { lines } = figures[i];
        const fade = (alpha: number) => {
          ink.globalAlpha = clamp(alpha) * shown;
        };
        if (part === "under" && lines.length) {
          fade(0.62);
          ink.strokeStyle = LINE_MARK;
          ink.lineWidth = 1;
          ink.beginPath();
          for (const [x1, y1, x2, y2] of lines) {
            ink.moveTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5);
            ink.lineTo(Math.round(x2) + 0.5, Math.round(y2) + 0.5);
          }
          ink.stroke();
        }
        figures[i][part]?.(ink, {
          t: played(i),
          seconds,
          moves: !still,
          spots: i === near ? spots : figures[i].spots,
          color: (index) =>
            figures[i].heat?.(index) ?? cells[index]?.color ?? MISSING,
          fade,
          strength: (index) => (lit && !lit.has(index) ? 0.2 : 1),
          solid: (x, y, side, color, { alpha = 1, hollow, as } = {}) =>
            put(
              ...([x, y, side, side, FORMS[as ?? "cell"]] as const),
              ...([color, alpha * shown, hollow] as const),
            ),
          glow: (x, y, radius, color, alpha) =>
            solids?.glow(x, y, radius, color, alpha * shown),
        });
      };

      const passing = [from, ...(to === from ? [] : [to])];
      for (const i of passing) own(i, "under");

      if (entry) {
        const { spare } = entry;
        for (let i = 0; i < spare.inks.length; i += 1) {
          const k = i * 4;
          const t = ease(clamp((e - hash(i) * 0.3) / 0.6));
          if (t >= 1) continue;
          // They shrink into the marks that take their place.
          const b = (i % n) * 4;
          const [x, y] = [0, 1].map(
            (c) => spare.spots[k + c] + (base[b + c] - spare.spots[k + c]) * t,
          );
          const side = spare.spots[k + 2] * (1 - t);
          put(x, y, side, side, entry.form, spare.inks[i], spare.spots[k + 3]);
        }
      }

      const shape = (i: number) => (figures[i].cells ? 0 : 1);
      form =
        shape(from) + (shape(to) - shape(from)) * ease(clamp((p - 0.25) / 0.5));
      if (entry)
        form = entry.form + (form - entry.form) * ease(clamp((e - 0.35) / 0.5));
      const { scene } = figures[near];
      const t = scene?.shows ? played(near) : 1;
      // Many marks share a few lights.
      const every = Math.ceil(n / 220);
      for (let i = 0; i < n; i += 1) {
        const k = i * 4;
        flight(way, q, i, p, start, end, room);
        // The marks of one picture do not all stand equally far forward.
        let lifted = q.near + hash(i, 0.754877) * 0.014;
        let { spin } = q;
        if (entry) {
          base[k] = q.x;
          base[k + 1] = q.y;
          base[k + 2] = q.side;
          base[k + 3] = q.alpha;
          flight(entry.way, q, i, e, entry.spots, base, room);
          spin += q.spin;
          lifted = Math.max(lifted, q.near);
        }
        if (q.alpha > 0.02) {
          if (lens) {
            const [dx, dy] = [q.x - pointer.fx, q.y - pointer.fy];
            const far = Math.hypot(dx, dy);
            if (far < LENS) {
              const f = (1 - far / LENS) ** 2 * lens;
              q.x += dx * f * 0.5;
              q.y += dy * f * 0.5;
              q.side *= 1 + 0.6 * f;
              lifted += 0.1 * f;
            }
          }
          for (const w of waves) {
            const age = (now - w.start) / 1000;
            const [dx, dy] = [q.x - w.x, q.y - w.y];
            const far = Math.hypot(dx, dy) || 1;
            const crest = Math.exp(-(((far - age * 760) / 46) ** 2));
            const push = crest * 20 * Math.exp(-age * 2.4);
            q.x += (dx / far) * push;
            q.y += (dy / far) * push;
            q.side *= 1 + push * 0.035;
          }
        }
        const { x, y, side, alpha } = q;
        spots[k] = x;
        spots[k + 1] = y;
        spots[k + 2] = side;
        spots[k + 3] = alpha;
        if (alpha < 0.02 || side < 0.4) continue;

        const cell = cells[i];
        const shows = t < 1 ? scene!.shows!(i, t) : 1;
        const arrived = !entry || e > 0.42 + hash(i) * 0.16;
        const color = !arrived
          ? entry!.inks[i]
          : shows <= 0
            ? MISSING
            : (figures[hash(i) < p ? to : from].heat?.(i) ?? cell.color);
        const strong = lit && !lit.has(i) ? alpha * 0.2 : alpha;
        const hollow = cell.hollow && arrived;
        put(
          ...([x, y, side * q.wide, side * q.high] as const),
          ...([q.tile > 0.9 ? -1 : form, color, strong, hollow] as const),
          ...([lifted, i % 3 ? 0 : spin, i % 3 ? spin : 0] as const),
        );
        if (solids && !hollow) {
          const gone = Math.hypot(x - before4[k], y - before4[k + 1]);
          // A fast one leaves a streak, a still one a little warmth.
          if (!fresh && !still && gone > 4 && passed > 0) {
            const long = Math.min(150, (gone / passed) * 0.05) / gone;
            solids.streak(
              x,
              y,
              x + (before4[k] - x) * long,
              y + (before4[k + 1] - y) * long,
              side * 0.42,
              color,
              strong * 0.5,
            );
          }
          if (i % every === 0)
            solids.glow(
              x,
              y,
              side * 1.5 * Math.sqrt(every) + 14,
              color,
              strong * 0.2,
            );
        }
        if (!cell.sign || side < 9 || shows <= 0 || !arrived || p > 0) continue;
        over.globalAlpha = strong;
        if (cell.sign === "cracked") crack(over, x, y, side, shows);
        else {
          over.strokeStyle = GROUND;
          over.lineWidth = side * 0.13;
          over.globalAlpha = strong * shows;
          over.beginPath();
          over.moveTo(x - side * 0.25, y + side * 0.01);
          over.lineTo(x - side * 0.06, y + side * 0.2);
          over.lineTo(x + side * 0.27, y - side * 0.2);
          over.stroke();
        }
      }
      for (const i of passing) own(i, "over");

      const chosen = figures[near].mark;
      const shown = present(near);
      if (chosen !== undefined && shown > 0) {
        const k = chosen * 4;
        over.globalAlpha = shown;
        over.strokeStyle = LOCK;
        over.lineWidth = 2;
        ring(over, spots[k], spots[k + 1], spots[k + 2] + 9);
      }
      over.globalAlpha = 1;

      if (!solids) return;
      // The board turns while the marks travel, one way and then the other.
      const go = Math.sin(Math.PI * p);
      const open = entry ? Math.sin(Math.PI * clamp((e - 0.2) / 0.8)) : 0;
      const [sx, sy] = still
        ? [0, 0]
        : [Math.sin(swayed * 0.55) * 0.09, Math.sin(swayed * 0.4) * 0.05];
      const on = pointer.power;
      solids.draw({
        W,
        H,
        ratio: pixels.ratio() * zoom,
        eye: {
          x: W * (0.5 + sx + lean.x * 0.2),
          y: H * (sy + lean.y * 0.3 - 0.04),
          far: Math.max(W, H) * 0.95,
        },
        yaw: go * (from % 2 ? -0.5 : 0.5) + open * 0.24,
        pitch: go * 0.3 + open * 0.46,
        lamp: {
          x: W * (0.5 + sx * 3.4) * (1 - on) + pointer.fx * on,
          y: H * 0.42 * (1 - on) + pointer.fy * on,
          power: 0.7 + 0.5 * on,
        },
        sweep: shine,
        quiet: film.current.quiet[near] ?? { x: 0, y: 0 },
        wall: entry?.way === "burst" ? ease(clamp(e * 1.6)) : 1,
        seconds: swayed,
        scroll: passedBy,
        waves: waves.map((w) => ({
          x: w.x,
          y: w.y,
          age: Math.max(0.001, (now - w.start) / 1000),
        })),
      });
    }
  };

  const start = () => {
    if (!frame && !document.hidden) {
      before = performance.now() - 16;
      frame = requestAnimationFrame(tick);
    }
  };
  const eye = new IntersectionObserver(([part]) => {
    seen = part.isIntersecting;
    if (seen) start();
  });
  eye.observe(paper);
  const stir = () => {
    stirred = performance.now();
    start();
  };
  const signs = ["scroll", "pointermove", "pointerdown", "keydown"];
  for (const sign of signs)
    window.addEventListener(sign, stir, { passive: true });
  document.addEventListener("visibilitychange", stir);
  start();

  return {
    wake: start,
    /** x, y, side, alpha of every mark as last drawn. */
    spots: () => spots,
    point(x: number, y: number, on: boolean) {
      if (on && !pointer.on && pointer.power < 0.05) {
        pointer.fx = x;
        pointer.fy = y;
      }
      Object.assign(pointer, on ? { x, y, on } : { on });
      start();
    },
    /** A wave through the marks, from where they were touched. */
    touch(x: number, y: number) {
      waves = [...waves.slice(-2), { x, y, start: performance.now() }];
      start();
    },
    stop() {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      eye.disconnect();
      for (const sign of signs) window.removeEventListener(sign, stir);
      document.removeEventListener("visibilitychange", stir);
      if (inks.length && spots.length)
        left = { spots: spots.slice(), inks, form };
      if (solids) giveBack();
    },
  };
}
