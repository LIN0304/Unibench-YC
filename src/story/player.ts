/*
 * The drawing loop behind a simple page. It reads how far the reader has
 * scrolled, puts every square where it is on its way between two pictures,
 * plays the picture's own scene once it has arrived, and then rests. It draws
 * nothing while nothing moves, is out of sight or in a hidden tab, and a page
 * left alone slows to a stop.
 */
import { EMBER_RAMP, GROUND, LINE_MARK, LOCK, MISSING } from "../lib/inks";
import { prefersReducedMotion } from "../lib/motion";
import type { Figure, View } from "./figures";
import { MARK_AT, MARK_TILE, clamp, ease, flight, hash, mark } from "./flight";
import type { Spot, Spots, Way } from "./flight";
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
/** Where in the travel between two steps the squares move. */
const travel = (p: number) => clamp((p - 0.08) / 0.84);

const FIRST_MS = 1500;
const NEXT_MS = 1500;
const CHANGE_MS = 1000;
/** A light passes over a resting picture this often. */
const SHINE_EVERY_MS = 6500;
const SHINE_MS = 1300;
/** What turns by itself does so this long after the reader's last move. */
const AWAKE_MS = 30_000;
const SLOWING_MS = 2500;
/** How far around the pointer the squares swell. */
const LENS = 130;

/** What the loop draws; always the newest, without restarting it. */
export interface Film {
  figures: Figure[];
  steps: StoryStep[];
  cells: Cell[];
  /** The squares a pointed-at name speaks for; the others step back. */
  lit: Set<number> | null;
  onStep: (index: number) => void;
}

/** Squares that travel in: from where, in which colours. */
interface Entry {
  way: Way;
  start: number;
  ms: number;
  spots: Spots;
  inks: string[];
  /** Squares the next picture has no use for; they fade on the way. */
  spare: { spots: Spots; inks: string[] };
}

/** Where the last page left its squares: the next page starts from there. */
let left: { spots: Spots; inks: string[] } | null = null;

const shades = new Map<string, [string, string]>();
/** The top and the side of a block in this colour. */
function sides(color: string): [string, string] {
  const known = shades.get(color);
  if (known) return known;
  const mix = (share: number) => {
    const part = (hex: string, at: number) =>
      Number.parseInt(hex.slice(at, at + 2), 16);
    const to = [1, 3, 5].map((at) =>
      Math.round(part(color, at) * share + part(GROUND, at) * (1 - share)),
    );
    return `rgb(${to.join(" ")})`;
  };
  const made: [string, string] = [mix(0.62), mix(0.36)];
  shades.set(color, made);
  return made;
}

/** Starts from the squares of `old`, shared out over n new ones. */
function enter(
  old: { spots: Spots; inks: string[] },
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
      // More new squares than old: the others appear on the way.
      if (from + i >= seen.length) spots[i * 4 + 3] = 0;
      inks.push(old.inks[k]);
    }
    return { spots, inks };
  };
  const spare = n ? Math.max(0, seen.length - n) : 0;
  return { way, start, ms, ...take(0, n), spare: take(n, spare) };
}

/** A broken square: two halves that no longer meet. */
function cracked(
  ink: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: number,
  open: number,
) {
  const teeth = [
    [0.58, 0],
    [0.4, 0.28],
    [0.62, 0.5],
    [0.38, 0.76],
    [0.52, 1],
  ];
  const [l, t] = [x - side / 2, y - side / 2];
  const gap = side * 0.11 * open;
  for (const half of [-1, 1]) {
    const [dx, dy] = [half * gap, half * gap * 0.9];
    const edge = half < 0 ? 0 : 1;
    ink.beginPath();
    ink.moveTo(l + side * edge + dx, t + dy);
    for (const [u, v] of teeth)
      ink.lineTo(l + side * u + dx, t + side * v + dy);
    ink.lineTo(l + side * edge + dx, t + side + dy);
    ink.fill();
  }
}

export function play(
  root: HTMLElement,
  paper: HTMLCanvasElement,
  film: { current: Film },
) {
  const ink = paper.getContext("2d");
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
  let stirred = performance.now();
  /** When each step's own scene began, for the steps as they are now. */
  let began: (number | undefined)[] = [];
  let told: StoryStep[] | null = null;
  let spots: Spots = new Float32Array(0);
  let base: Spots = new Float32Array(0);
  let inks: string[] = [];
  let turned: Spots = new Float32Array(0);
  const poses: Spots[] = [new Float32Array(0), new Float32Array(0)];
  const q: Spot = { x: 0, y: 0, side: 0, alpha: 0, wide: 1, high: 1 };
  const pointer = { x: 0, y: 0, fx: 0, fy: 0, on: false, power: 0 };
  const lean = { x: 0, y: 0 };
  let waves: { x: number; y: number; start: number }[] = [];

  const tick = (now: number) => {
    frame = 0;
    const { figures, steps, cells, lit, onStep } = film.current;
    if (!ink || !figures.length || !seen) return;
    const still = prefersReducedMotion();
    const passed = Math.min(50, now - before) / 1000;
    before = now;
    const sections = [...root.querySelectorAll<HTMLElement>(".story-step")];
    const box = paper.getBoundingClientRect();
    const [W, H] = [box.width, box.height || 1];
    const room = { W, H };
    const n = cells.length;

    // How far each step has come up: 0 below the stage, 1 in place.
    const come = sections.map((s, i) =>
      clamp(1 - early(i) - (s.getBoundingClientRect().top - box.top) / H),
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
    const old = at;
    if (still) at = Math.round(target);
    else if (first || Math.abs(target - at) < 0.001) at = target;
    else at += (target - at) * (1 - Math.exp(-passed * 13));
    const speed = first ? 0 : Math.abs(at - old) / Math.max(passed, 0.004);

    // New squares come from the page before, or out of the company mark;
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
            spare: { spots: new Float32Array(0), inks: [] },
          };
        }
      } else entry = enter({ spots, inks }, n, "fly", now, CHANGE_MS);
      told = steps;
      began = [];
      left = null;
    }
    const e = entry ? clamp((now - entry.start) / entry.ms) : 1;
    // Names wait until the company mark has let its squares go.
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

    // The pointer: a lens over the squares, and a lean for what turns.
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
      shine >= 0;
    const state = [at, figures, cells, lit, W, H];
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
      if (!ink) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [wide, high] = [Math.round(W * ratio), Math.round(H * ratio)];
      const fresh = paper.width !== wide || paper.height !== high;
      if (fresh) {
        paper.width = wide;
        paper.height = high;
      }
      ink.setTransform(ratio, 0, 0, ratio, 0, 0);
      // Fast squares leave light behind: the frame before is only dimmed.
      const rush = Math.max(
        p > 0 && p < 1 ? clamp(speed * 0.7) : 0,
        entry
          ? Math.sin(
              Math.PI * (entry.way === "burst" ? clamp((e - 0.28) / 0.72) : e),
            )
          : 0,
      );
      const trail = still || fresh ? 0 : rush * 0.78;
      if (trail < 0.05) ink.clearRect(0, 0, W, H);
      else {
        ink.globalCompositeOperation = "destination-out";
        ink.globalAlpha = 1 - trail;
        ink.fillRect(0, 0, W, H);
        ink.globalCompositeOperation = "source-over";
      }

      const start = pose(from, 0);
      const end = to === from ? start : pose(to, 1);
      if (spots.length !== n * 4) {
        spots = new Float32Array(n * 4);
        base = new Float32Array(n * 4);
        turned = new Float32Array(n * 3);
      }
      const way = steps[to].via ?? "fly";
      const lens =
        pointer.power > 0.01 && figures[near].labels.length < n / 3
          ? pointer.power
          : 0;
      for (let i = 0; i < n; i += 1) {
        const k = i * 4;
        flight(way, q, i, p, start, end, room);
        if (entry) {
          base[k] = q.x;
          base[k + 1] = q.y;
          base[k + 2] = q.side;
          base[k + 3] = q.alpha;
          flight(entry.way, q, i, e, entry.spots, base, room);
        }
        if (q.alpha > 0.02) {
          if (lens) {
            const [dx, dy] = [q.x - pointer.fx, q.y - pointer.fy];
            const far = Math.hypot(dx, dy);
            if (far < LENS) {
              const f = (1 - far / LENS) ** 2 * lens;
              q.x += dx * f * 0.5;
              q.y += dy * f * 0.5;
              q.side *= 1 + 0.8 * f;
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
        turned[i * 3] = Math.abs(q.wide);
        turned[i * 3 + 1] = Math.abs(q.high);
        turned[i * 3 + 2] = clamp(
          Math.hypot(q.x - spots[k], q.y - spots[k + 1]) / (q.side + 2),
        );
        spots[k] = q.x;
        spots[k + 1] = q.y;
        spots[k + 2] = q.side;
        spots[k + 3] = q.alpha;
      }
      if (inks.length !== n || inks[0] !== cells[0]?.color)
        inks = cells.map((cell) => cell.color);

      const about = (i: number): Omit<View, "fade"> => ({
        t: played(i),
        seconds,
        moves: !still,
        spots: i === near ? spots : figures[i].spots,
        color: (index) => cells[index]?.color ?? MISSING,
      });
      /** How present a figure's own drawing is while the reader passes. */
      const present = (i: number) =>
        (i === from ? 1 - clamp(p / 0.25) : clamp((p - 0.75) / 0.25)) *
        ease(clamp((e - 0.55) / 0.45));
      const own = (i: number, part: "under" | "over") => {
        const shown = present(i);
        if (shown <= 0) return;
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
        figures[i][part]?.(ink, { ...about(i), fade });
      };

      const passing = [from, ...(to === from ? [] : [to])];
      for (const i of passing) own(i, "under");
      // Crossing squares add up like light. A square that stands still adds
      // only what the dimming took, so it keeps its own colour.
      const adds = rush > 0.3;
      const share = (pace: number) =>
        adds ? Math.max(1 - trail, 0.72 * pace) : 1;
      if (adds) ink.globalCompositeOperation = "lighter";
      if (entry) {
        const { spare } = entry;
        for (let i = 0; i < spare.inks.length; i += 1) {
          const k = i * 4;
          const t = ease(clamp((e - hash(i) * 0.3) / 0.6));
          if (t >= 1) continue;
          const b = (i % n) * 4;
          const [x, y] = [0, 1].map(
            (c) => spare.spots[k + c] + (base[b + c] - spare.spots[k + c]) * t,
          );
          const side = spare.spots[k + 2] * (1 - 0.5 * t);
          ink.globalAlpha = spare.spots[k + 3] * (1 - t) * share(clamp(t * 9));
          ink.fillStyle = spare.inks[i];
          ink.fillRect(x - side / 2, y - side / 2, side, side);
        }
      }

      // Blocks: their tops and sides first, so no front is covered.
      const solid =
        ((figures[from].solid ?? 0) * (1 - clamp(p / 0.2)) +
          (to === from
            ? 0
            : (figures[to].solid ?? 0) * clamp((p - 0.8) / 0.2))) *
        clamp((e - 0.8) / 0.2);
      if (solid > 0)
        for (let i = 0; i < n; i += 1) {
          const k = i * 4;
          const alpha = spots[k + 3];
          if (alpha < 0.05 || cells[i].hollow) continue;
          const side = spots[k + 2];
          const [l, t] = [spots[k] - side / 2, spots[k + 1] - side / 2];
          const d = side * solid;
          const [top, flank] = sides(cells[i].color);
          ink.globalAlpha = lit && !lit.has(i) ? alpha * 0.2 : alpha;
          ink.fillStyle = top;
          ink.beginPath();
          ink.moveTo(l, t);
          ink.lineTo(l + d, t - d);
          ink.lineTo(l + side + d, t - d);
          ink.lineTo(l + side, t);
          ink.fill();
          ink.fillStyle = flank;
          ink.beginPath();
          ink.moveTo(l + side, t);
          ink.lineTo(l + side + d, t - d);
          ink.lineTo(l + side + d, t + side - d);
          ink.lineTo(l + side, t + side);
          ink.fill();
        }

      const { scene } = figures[near];
      const t = scene?.shows ? played(near) : 1;
      for (let i = 0; i < n; i += 1) {
        const k = i * 4;
        const [x, y, side, alpha] = [
          spots[k],
          spots[k + 1],
          spots[k + 2],
          spots[k + 3],
        ];
        if (alpha < 0.02 || side < 0.4) continue;
        const cell = cells[i];
        const shows = t < 1 ? scene!.shows!(i, t) : 1;
        const arrived = !entry || e > 0.42 + hash(i) * 0.16;
        const color = !arrived
          ? entry!.inks[i]
          : shows <= 0
            ? MISSING
            : (figures[hash(i) < p ? to : from].heat?.(i) ?? cell.color);
        ink.globalAlpha =
          (lit && !lit.has(i) ? alpha * 0.2 : alpha) * share(turned[i * 3 + 2]);
        const [w, h] = [side * turned[i * 3], side * turned[i * 3 + 1]];
        if (cell.hollow && arrived) {
          ink.strokeStyle = color;
          ink.lineWidth = Math.max(0.8, side * 0.12);
          const [iw, ih] = [w - ink.lineWidth, h - ink.lineWidth];
          // Hollow, not see-through: no line shows inside a large one.
          if (side > 14) {
            ink.fillStyle = GROUND;
            ink.fillRect(x - w / 2, y - h / 2, w, h);
          }
          if (iw > 0 && ih > 0) ink.strokeRect(x - iw / 2, y - ih / 2, iw, ih);
          continue;
        }
        ink.fillStyle = color;
        const signed = cell.sign && side >= 9 && shows > 0 && arrived;
        if (signed && cell.sign === "cracked") cracked(ink, x, y, side, shows);
        else ink.fillRect(x - w / 2, y - h / 2, w, h);
        if (signed && cell.sign === "checked") {
          ink.strokeStyle = GROUND;
          ink.lineWidth = side * 0.13;
          ink.globalAlpha *= shows;
          ink.beginPath();
          ink.moveTo(x - side * 0.25, y + side * 0.01);
          ink.lineTo(x - side * 0.06, y + side * 0.2);
          ink.lineTo(x + side * 0.27, y - side * 0.2);
          ink.stroke();
        }
        if (shine >= 0 && side > 2) {
          const band = (x + y * 0.5) / (W + H * 0.5) - shine * 1.3 + 0.15;
          const glow = Math.exp(-((band / 0.05) ** 2));
          if (glow > 0.05) {
            ink.globalAlpha = alpha * glow * 0.65;
            ink.fillStyle = "#fff6e8";
            ink.fillRect(x - w / 2, y - h / 2, w, h);
          }
        }
      }
      ink.globalCompositeOperation = "source-over";
      for (const i of passing) own(i, "over");

      const chosen = figures[near].mark;
      const shown = present(near);
      if (chosen !== undefined && shown > 0) {
        const k = chosen * 4;
        const side = spots[k + 2] + 9;
        ink.globalAlpha = shown;
        ink.strokeStyle = LOCK;
        ink.lineWidth = 2;
        ink.strokeRect(
          spots[k] - side / 2,
          spots[k + 1] - side / 2,
          side,
          side,
        );
      }
      ink.globalAlpha = 1;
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
    /** x, y, side, alpha of every square as last drawn. */
    spots: () => spots,
    point(x: number, y: number, on: boolean) {
      if (on && !pointer.on && pointer.power < 0.05) {
        pointer.fx = x;
        pointer.fy = y;
      }
      Object.assign(pointer, on ? { x, y, on } : { on });
      start();
    },
    /** A wave through the squares, from where they were touched. */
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
      if (inks.length && spots.length) left = { spots: spots.slice(), inks };
    },
  };
}
