/*
 * The drawing loop behind a pinned picture. When the reader reaches the next
 * step, every mark goes to its new place by itself and stays there: wherever
 * the scroll stops, the picture is whole. It draws only while something moves
 * and it is in sight; a picture that turns rests once the reader is away.
 */
import { GLINT, plate } from "../cosmic/pixelAlloy";
import { EMBER_RAMP, GROUND, LOCK, REST } from "../lib/inks";
import { prefersReducedMotion } from "../lib/motion";
import { traceHex } from "../space/comb";
import type { Figure } from "./figures";
import { clamp, glide, settle } from "./flight";
import type { Spot, Spots } from "./flight";
import type { Cell } from "./types";

const GLIDE_MS = 900;
const OPEN_MS = 800;
const AWAKE_MS = 30_000;
/** A glint takes this long to cross a number, and comes back so often. */
const PASS_MS = 1100;
const AGAIN_MS = 8000;
const EMBER = EMBER_RAMP[2];
/** A rule: there to be followed, not looked at. */
const RULE = "#2b2520";

/** What the loop draws; always the newest, without restarting it. */
export interface Film {
  figures: Figure[];
  cells: Cell[];
  /** The step the reader is at. */
  at: number;
  /** Changes when the steps say something new, not when their room does. */
  told: unknown;
  /** How much larger than its own px a figure is drawn. */
  zoom: number;
  /** The marks a pointed-at name speaks for; the others step back. */
  lit: ReadonlySet<number> | null;
  /** The mark under the pointer, or -1. */
  over: number;
}

/** Cells drawn once and stamped: a face with an edge of light on top. */
const stamps = new Map<string, HTMLCanvasElement>();
function stamp(color: string, high: number, hollow: boolean, hair: number) {
  const key = `${color} ${high} ${hollow}`;
  let own = stamps.get(key);
  if (own) return own;
  own = document.createElement("canvas");
  const wide = Math.ceil((high * 2) / Math.sqrt(3));
  own.width = wide + 2;
  own.height = high + 2;
  const ink = own.getContext("2d")!;
  const [x, y] = [own.width / 2, own.height / 2];
  const face = (inset: number) => {
    ink.beginPath();
    traceHex(ink, x, y, high / 2 - inset);
  };
  if (hollow) {
    ink.strokeStyle = color;
    ink.lineWidth = Math.max(hair, high * 0.09);
    face(ink.lineWidth / 2);
    ink.stroke();
  } else {
    ink.fillStyle = color;
    face(0);
    ink.fill();
    if (high >= 12) {
      // Metal, not lamp: lighter where the light falls, darker below.
      const fall = ink.createLinearGradient(0, 0, 0, own.height);
      fall.addColorStop(0, "rgba(255, 246, 232, 0.24)");
      fall.addColorStop(0.5, "rgba(255, 246, 232, 0)");
      fall.addColorStop(0.5, "rgba(5, 4, 3, 0.1)");
      fall.addColorStop(1, "rgba(5, 4, 3, 0.42)");
      ink.fillStyle = fall;
      ink.fill();
      const edge = ink.createLinearGradient(0, 0, 0, own.height * 0.6);
      edge.addColorStop(0, "rgba(255, 246, 232, 0.7)");
      edge.addColorStop(1, "rgba(255, 246, 232, 0)");
      ink.strokeStyle = edge;
      ink.lineWidth = hair;
      face(hair / 2);
      ink.stroke();
    }
  }
  if (stamps.size > 400) stamps.clear();
  stamps.set(key, own);
  return own;
}

/** A tick, or a crack from top to foot: the verdict on a cell. */
function sign(
  ink: CanvasRenderingContext2D,
  kind: NonNullable<Cell["sign"]>,
  x: number,
  y: number,
  side: number,
) {
  ink.strokeStyle = GROUND;
  ink.lineWidth = side * 0.13;
  ink.beginPath();
  const line =
    kind === "checked"
      ? [
          [-0.25, 0.01],
          [-0.06, 0.2],
          [0.27, -0.2],
        ]
      : [
          [0.06, -0.52],
          [-0.1, -0.22],
          [0.12, 0],
          [-0.12, 0.26],
          [0, 0.52],
        ];
  for (const [u, v] of line) ink.lineTo(x + side * u, y + side * v);
  ink.stroke();
}

export function play(canvas: HTMLCanvasElement, film: { current: Film }) {
  const ink = canvas.getContext("2d");
  let frame = 0;
  let timer = 0;
  let seen = true;
  let stirred = performance.now();
  let seconds = 0;
  let before = 0;
  /** The picture on show, the one it came from, and since when. */
  let shown: Figure | null = null;
  let old: Figure | null = null;
  let told: unknown;
  let at = -1;
  let began = 0;
  let long = OPEN_MS;
  let from: { spots: Spots; inks: string[] } | null = null;
  let spots: Spots = new Float32Array(0);
  let inks: string[] = [];
  let pose: Spots = new Float32Array(0);
  let drawnFor: unknown[] = [];
  const q: Spot = { x: 0, y: 0, side: 0, alpha: 0, done: 0 };

  const tick = (now: number) => {
    frame = 0;
    const { figures, cells, zoom, lit, over } = film.current;
    const figure = figures[Math.min(film.current.at, figures.length - 1)];
    if (!ink || !figure || !seen) return;
    const still = prefersReducedMotion();
    const passed = Math.min(50, now - before) / 1000;
    before = now;

    if (figure !== shown) {
      // New room for the same picture is no reason to move.
      if (at !== film.current.at || told !== film.current.told) {
        from = shown && spots.length ? { spots: spots.slice(), inks } : null;
        old = shown;
        began = now;
        long = shown ? GLIDE_MS : OPEN_MS;
      }
      shown = figure;
      told = film.current.told;
      at = film.current.at;
    }
    const age = still ? Infinity : now - began;
    const p = clamp(age / long);
    const t = clamp((age - long * 0.45) / 1000 / (figure.seconds ?? 0.001));
    const turns =
      !still && figure.live !== undefined && now - stirred < AWAKE_MS;
    if (turns) seconds += passed;
    const whole = long * 0.45 + (figure.seconds ?? 0.5) * 1000;
    const since = figure.alloy && !still ? (age - whole) % AGAIN_MS : -1;
    const passes = since >= 0 && since < PASS_MS && now - stirred < AWAKE_MS;
    const glint =
      GLINT[0] + (passes ? (GLINT[1] - GLINT[0]) * (since / PASS_MS) : 0);
    if (figure.alloy && !still && !passes) {
      window.clearTimeout(timer);
      timer = window.setTimeout(start, AGAIN_MS - Math.max(0, since));
    }

    const box = canvas.getBoundingClientRect();
    const [W, H] = [box.width / zoom, box.height / zoom];
    const state = [figure, cells, lit, over, W, H];
    const moving = p < 1 || t < 1 || turns || passes;
    if (moving || state.some((part, i) => part !== drawnFor[i])) {
      drawnFor = moving ? [] : state;
      draw(ink);
    }
    if (moving || drawnFor.length === 0) frame = requestAnimationFrame(tick);

    function draw(ink: CanvasRenderingContext2D) {
      const n = cells.length;
      const ratio = Math.min(3, window.devicePixelRatio || 1) * zoom;
      const [wide, high] = [Math.round(W * ratio), Math.round(H * ratio)];
      if (canvas.width !== wide || canvas.height !== high) {
        canvas.width = wide;
        canvas.height = high;
      }
      ink.setTransform(ratio, 0, 0, ratio, 0, 0);
      ink.clearRect(0, 0, W, H);
      ink.lineJoin = "round";

      const { lead } = figure!;
      const color = (index: number) =>
        lit
          ? lit.has(index)
            ? EMBER
            : REST
          : lead
            ? lead.has(index)
              ? EMBER
              : REST
            : (cells[index]?.color ?? REST);
      const cell = (
        x: number,
        y: number,
        side: number,
        ink6: string,
        alpha: number,
        hollow = false,
      ) => {
        const own = Math.min(320, Math.round(side * ratio));
        if (own < 1 || alpha < 0.02) return;
        const face = stamp(ink6, own, hollow, Math.max(1, ratio * 0.8));
        ink.globalAlpha = alpha;
        const [w, h] = [
          (face.width * side) / own,
          (face.height * side) / own,
        ];
        ink.drawImage(face, x - w / 2, y - h / 2, w, h);
      };
      const own = (figure: Figure, share: number, t: number) => {
        if (share <= 0) return;
        const fade = (alpha: number) => {
          ink.globalAlpha = clamp(alpha) * share;
        };
        fade(1);
        ink.strokeStyle = RULE;
        ink.lineWidth = 1;
        ink.beginPath();
        const crisp = (v: number) => (Math.round(v * ratio) + 0.5) / ratio;
        for (const [x1, y1, x2, y2] of figure.lines) {
          ink.moveTo(x1 === x2 ? crisp(x1) : x1, y1 === y2 ? crisp(y1) : y1);
          ink.lineTo(x1 === x2 ? crisp(x2) : x2, y1 === y2 ? crisp(y2) : y2);
        }
        ink.stroke();
        figure.under?.({
          ink,
          t,
          color,
          fade,
          cell: (x, y, side, ink6, { alpha = 1, hollow } = {}) =>
            cell(x, y, side, ink6, alpha * share, hollow),
          glint,
          hair: Math.max(1, ratio * 0.5) / ratio,
        });
      };
      if (old && p < 0.4) own(old, 1 - p / 0.4, 1);
      own(figure!, clamp((p - 0.4) / 0.4), t);

      let to = figure!.spots;
      if (figure!.live && !still) {
        if (pose.length !== to.length) pose = new Float32Array(to.length);
        pose.set(to);
        figure!.live(seconds, pose);
        to = pose;
      }
      if (spots.length !== n * 4) spots = new Float32Array(n * 4);
      const shape = (one: Figure) =>
        one.alloy?.marks ? "plate" : one.cells ? "cell" : "dot";
      const cut = shape(settle(p) < 0.5 && old ? old : figure!);
      const { alloy } = figure!;
      const hair = Math.max(1, ratio * 0.5) / ratio;
      const next = new Array<string>(n);
      for (let i = 0; i < n; i += 1) {
        glide(q, i, n, p, from?.spots ?? null, to);
        const { x, y, side, alpha, done } = q;
        spots.set([x, y, side, alpha], i * 4);
        const paint = color(i);
        next[i] = done < 0.5 && from?.inks[i] ? from.inks[i] : paint;
        if (alpha < 0.02 || side < 0.4) continue;
        const { hollow, sign: verdict } = cells[i];
        if (cut === "plate" && next[i] === EMBER) {
          ink.globalAlpha = alpha;
          const u = alloy ? (x - alloy.x) / alloy.w : 0;
          const v = alloy ? (y - alloy.y) / alloy.h : 0.3;
          plate(ink, x, y, side, hair, u, v, i, glint);
          continue;
        }
        if (cut === "cell") {
          cell(x, y, side, next[i], alpha, hollow);
          if (verdict && side >= 9 && p > 0.7) {
            ink.globalAlpha = alpha * clamp((p - 0.7) / 0.3);
            sign(ink, verdict, x, y, side);
          }
          continue;
        }
        ink.globalAlpha = alpha;
        ink.beginPath();
        if (hollow) {
          const wide = Math.min(side * 0.4, Math.max(1, side * 0.14));
          ink.strokeStyle = next[i];
          ink.lineWidth = wide;
          ink.arc(x, y, (side - wide) / 2, 0, Math.PI * 2);
          ink.stroke();
        } else {
          ink.fillStyle = next[i];
          ink.arc(x, y, side / 2, 0, Math.PI * 2);
          ink.fill();
        }
      }
      inks = next;

      // The one the step is about, and the one under the pointer.
      for (const index of new Set([figure!.mark ?? -1, over])) {
        if (index < 0 || index >= n || p < 1) continue;
        const [x, y, side, alpha] = spots.subarray(index * 4);
        if (alpha < 0.3 || side < 1) continue;
        ink.globalAlpha = 1;
        ink.strokeStyle = LOCK;
        ink.lineWidth = 1.5;
        ink.beginPath();
        if (alloy?.marks) {
          const far = side / 2 + 3;
          ink.rect(x - far, y - far, far * 2, far * 2);
        } else if (figure!.cells) traceHex(ink, x, y, side / 2 + 4);
        else ink.arc(x, y, side / 2 + 4, 0, Math.PI * 2);
        ink.stroke();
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
  eye.observe(canvas);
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
    stop() {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      eye.disconnect();
      for (const sign of signs) window.removeEventListener(sign, stir);
      document.removeEventListener("visibilitychange", stir);
    },
  };
}
