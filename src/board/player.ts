/*
 * Plays the Leaderboard's pictures: the cells of one fly over into the next
 * and turn over to their colours, painted by the same two painters as the
 * Pulse film (solid.ts in Three.js where a graphics chip can carry it, the
 * light one everywhere else). The board tips a little with the scroll and
 * towards the pointer, and a band of light passes over it now and then; left
 * alone it lies flat, and a picture at rest draws nothing.
 */
import { lockFrame } from "../lib/crystal";
import { carries, insists } from "../pulse/carries";
import { onIcons } from "../pulse/icons";
import { createPainter } from "../pulse/marks";
import type { Painter } from "../pulse/marks";
import { Pen } from "../pulse/pen";
import {
  MARKS,
  STRIDE,
  Sheet,
  between,
  clamp,
  distanceOf,
  poseOf,
  span,
} from "../pulse/sheet";
import type { Moment } from "../pulse/sheet";
import { pacer } from "../space/pace";
import type { Picture } from "./pictures";

/** The cells fly this long; the picture's own clock starts on the way. */
const FLY = 950;
const CLOCK = [520, 1500] as const;
const DONE = FLY + 1500;
const PATIENCE = 1500;
const FADE = 400;
/** A band of light takes this long, and comes back after this long. */
const GLINT = 1400;
const AGAIN = 7000;
/** How far the board tips, in radians. */
const TIP = 0.05;
/** Ground round the picture, for shadows and for a board that turns. */
export const PAD = { x: 16, y: 14 };

export interface Hit {
  mark: number;
  x: number;
  y: number;
}
export interface Player {
  /** `w` is the picture's own width, without the ground round it. */
  show(picture: Picture, w: number): void;
  replay(): void;
  /** The mark at a point of the picture, or null. */
  find(x: number, y: number): Hit | null;
  hold(mark: number | null): void;
  /** Whether someone is looking: only then does it move by itself. */
  awake(on: boolean): void;
  /** Where the pointer is, from -1 to 1 on both sides of the middle. */
  tip(x: number, y: number): void;
  still(on: boolean): void;
  stop(): void;
}

/** The same sheet, moved by the ground round it. */
function set(sheet: Sheet) {
  const { data } = sheet;
  for (let at = 0; at < data.length; at += STRIDE) {
    data[at] += PAD.x;
    data[at + 1] += PAD.y;
  }
  return sheet;
}

export function createPlayer(box: HTMLElement, plane: HTMLElement): Player {
  const canvasOf = (name: string) => {
    const canvas = document.createElement("canvas");
    canvas.className = name;
    canvas.setAttribute("aria-hidden", "true");
    return canvas;
  };
  let marks = canvasOf("board-marks");
  const ink = canvasOf("board-ink");
  box.prepend(marks);
  plane.prepend(ink);
  const pen = new Pen(ink.getContext("2d")!);
  const pace = pacer();
  let painter: Painter | null = null;
  let solid = false;
  let gone = false;
  let shown: { picture: Picture; sheet: Sheet; w: number } | null = null;
  let was: Picture | null = null;
  let from = new Sheet();
  let ends: [Float32Array, Float32Array] | null = null;
  let loaded = false;
  let start = 0;
  let turns = 0;
  let high = 0;
  let ratio = 0;
  let frame = 0;
  let last = 0;
  /** How the board lies, where it is going, and the push of a scroll. */
  const lies = { x: 0, y: 0 };
  let goal = { x: 0, y: 0 };
  let push = 0;
  let scrolled = window.scrollY;
  let shone = 0;
  let again = 0;
  let watched = false;
  let still = false;
  let inked = "";
  let moment: Moment | null = null;
  let held: { mark: number; start: number } | null = null;

  const size = () => {
    if (!shown) return;
    const w = shown.w + PAD.x * 2;
    const full = Math.min(3, window.devicePixelRatio || 1);
    const next = (full * pace.ratio()) / Math.min(2, full);
    // Never shorter than the picture that is still leaving.
    const leaving = performance.now() - start < FLY ? (was?.h ?? 0) : 0;
    const h = Math.max(shown.picture.h, leaving) + PAD.y * 2;
    if (next === ratio && h === high) return;
    [ratio, high] = [next, h];
    inked = "";
    for (const one of [marks, ink]) {
      one.style.width = `${w}px`;
      one.style.height = `${h}px`;
    }
    painter?.resize(w, h, ratio);
    if (ratio < 0.7 * Math.min(2, full)) painter?.plain?.(true);
    ink.width = Math.round(w * full);
    ink.height = Math.round(h * full);
  };

  const draw = (now: number) => {
    frame = 0;
    if (!shown || !painter || !ends || document.hidden) return;
    const gap = Math.min(64, Math.max(0, now - last));
    last = now;
    const time = still ? DONE : now - start;
    const t = clamp(time / FLY);
    const clock = span(time, ...CLOCK);
    size();
    if (!loaded) painter.load(...ends);
    loaded = true;
    const { sheet, w } = shown;
    const ease = 1 - Math.exp(-gap / 150);
    push *= Math.exp(-gap / 190);
    lies.x += (goal.x + push - lies.x) * ease;
    lies.y += (goal.y - lies.y) * ease;
    const tips =
      Math.abs(goal.x + push - lies.x) + Math.abs(goal.y - lies.y) > 4e-4 ||
      Math.abs(push) > 4e-4;
    if (!tips) [lies.x, lies.y] = [goal.x, goal.y];
    const move = solid && !still ? Math.sin(Math.PI * t) ** 2 : 0;
    const side = turns % 2 ? 1 : -1;
    const swing = {
      x: -0.2 * move + (solid && !still ? lies.x : 0),
      y: side * 0.34 * move + (solid && !still ? lies.y : 0),
      z: -140 * move,
    };
    const look = {
      ...{ t, clockA: 1, clockB: clock, turnA: 0.01, turnB: sheet.turn },
      ...{ phase: 0, lean: 0, dive: false, rise: 1, time: 0, spin: 0 },
      swing,
      light: -2.2 + (still ? 0 : lies.y * 4),
      glint:
        still || now < shone ? 9 : -0.1 + 1.6 * clamp((now - shone) / GLINT),
      pivot: { x: w / 2 + PAD.x, y: high / 2 },
      held: held?.mark ?? -1,
      up: held
        ? still
          ? 1
          : 1 - (1 - clamp((now - held.start) / 420)) ** 3
        : 0,
    };
    moment = look;
    painter.draw(look);
    // The words lie on the board and turn with it.
    const turned = Math.abs(swing.x) + Math.abs(swing.y) > 1e-4;
    plane.style.transformOrigin = `50% ${high / 2}px`;
    plane.style.transform = turned
      ? `perspective(${distanceOf(w + PAD.x * 2, high)}px) translateZ(${swing.z.toFixed(1)}px) rotateX(${(-swing.x).toFixed(4)}rad) rotateY(${swing.y.toFixed(4)}rad)`
      : "";
    const busy = Boolean(held && !still && now - held.start < 420);
    const shows = [turns, t, clock, held?.mark, busy && now].join();
    if (shows !== inked) {
      inked = shows;
      write(look, now);
    }
    if (still) return;
    if (!insists() && pace.frame(now)) ratio = 0;
    const shines = now < shone + GLINT;
    if (time < DONE || busy || shines || (solid && tips)) wake();
    if (!shines && !again && watched)
      again = window.setTimeout(() => {
        again = 0;
        if (!watched || still) return;
        shone = performance.now();
        wake();
      }, AGAIN);
  };

  /** Lines pass under the cells: every cell is cut out of them. */
  const write = (look: Moment, now: number) => {
    if (!shown || !ends) return;
    const { g } = pen;
    const { t, clockB } = look;
    const full = ink.width / parseFloat(ink.style.width);
    g.setTransform(full, 0, 0, full, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, ink.width, ink.height);
    const at = (paint: () => void) => {
      g.save();
      g.translate(PAD.x, PAD.y);
      paint();
      g.restore();
      g.globalAlpha = 1;
    };
    const mark = held?.mark ?? null;
    if (was && t < 0.35) {
      pen.seen = 1 - span(t, 0, 0.3);
      at(() => was!.under?.(pen, 1, 1, null));
    }
    pen.seen = 1;
    at(() => shown!.picture.under?.(pen, span(t, 0.5, 1), clockB, mark));
    g.globalCompositeOperation = "destination-out";
    g.beginPath();
    for (let i = 0; i < MARKS; i += 1) {
      const { x, y, r, alpha } = poseOf(i, ...ends, look);
      if (r * alpha < 0.4) continue;
      for (let k = 0; k <= 6; k += 1) {
        const turn = (k * Math.PI) / 3 + Math.PI / 6;
        const reach = (r + 1.5) * 1.155;
        const [px, py] = [
          x + Math.cos(turn) * reach,
          y + Math.sin(turn) * reach,
        ];
        if (k) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
    }
    g.fill();
    g.globalCompositeOperation = "source-over";
    at(() => shown!.picture.over?.(pen, span(t, 0.5, 1), clockB, mark));
    if (held) {
      const pose = poseOf(held.mark, ...ends, look);
      const shut = still ? 1 : clamp((now - held.start) / 420);
      lockFrame(g, pose.x, pose.y, Math.max(pose.r * 1.5, 15), {
        shut: 1 - (1 - shut) ** 3,
        hot: -1,
      });
    }
  };
  const wake = () => {
    if (!gone) frame ||= requestAnimationFrame(draw);
  };

  /** Where every mark is now, as a sheet of its own: a move can turn round. */
  const caught = () => {
    const sheet = new Sheet();
    if (!shown || !ends || !moment) return sheet;
    sheet.data.set(ends[1]);
    for (let i = 0; i < MARKS; i += 1) {
      const pose = poseOf(i, ...ends, moment);
      const k = i * STRIDE;
      sheet.data.set([pose.x, pose.y, pose.r], k);
      sheet.data.set([0, 0, -1, pose.alpha], k + 4);
      // It has turned over, or it has not: from here on it stays so.
      sheet.data[k + 8] = pose.on > 0.5 ? -1 : 9;
    }
    return sheet;
  };
  const go = () => {
    ends = between(from, shown!.sheet);
    // A cell that is new here comes in with the face it will turn over from.
    for (let i = 0; i < MARKS; i += 1) {
      const when = i * STRIDE + 8;
      if (!from.has(i) && ends[1][when] >= 0) ends[0][when] = 9;
    }
    loaded = false;
    inked = "";
    turns += 1;
    start = performance.now();
    shone = start + FLY * 0.8;
    wake();
  };
  /** The page scrolls and the board gives a little. */
  const onScroll = () => {
    const by = window.scrollY - scrolled;
    scrolled = window.scrollY;
    if (!solid || still || !watched) return;
    push = clamp(push - by / 900, -0.14, 0.14);
    wake();
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  const take = (canvas: HTMLCanvasElement, next: Painter) => {
    const [old, under] = [painter, marks];
    [painter, marks, ratio, loaded] = [next, canvas, 0, false];
    if (canvas !== under) under.after(canvas);
    if (old) {
      canvas.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
      setTimeout(() => {
        old.destroy();
        under.remove();
      }, FADE);
    } else {
      if (canvas !== under) under.remove();
      // Nobody has seen the first picture come in yet.
      start = performance.now();
      shone = start + FLY * 0.8;
    }
    wake();
  };
  const light = () => {
    if (!painter && !gone) take(marks, createPainter(marks));
  };
  if (carries()) {
    const late = setTimeout(light, PATIENCE);
    void import("../pulse/solid")
      .then(({ createSolid }) => {
        clearTimeout(late);
        if (gone) return;
        const canvas = canvasOf("board-marks");
        const next = createSolid(canvas);
        solid = true;
        take(canvas, next);
      })
      .catch((error) => {
        console.warn("The solid picture is not available:", error);
        solid = false;
        light();
      });
  } else light();
  onIcons(() => {
    inked = "";
    wake();
  });

  return {
    show(picture, w) {
      // Another width is another layout, not another picture: it just stands.
      const resized = shown && shown.w !== w;
      if (resized) ratio = 0;
      was = resized ? null : (shown?.picture ?? null);
      from = resized ? new Sheet() : caught();
      shown = { picture, sheet: set(picture.sheet), w };
      held = null;
      go();
      if (resized) start = shone = performance.now() - DONE;
    },
    replay() {
      if (!shown) return;
      held = null;
      was = null;
      from = new Sheet();
      go();
    },
    find(x, y) {
      if (!shown || !ends || !moment) return null;
      let [best, near] = [-1, 22];
      for (let i = 0; i < MARKS; i += 1) {
        const pose = poseOf(i, ...ends, moment);
        if (pose.alpha * pose.r < 0.5) continue;
        const off = Math.max(0, Math.hypot(pose.x - x, pose.y - y) - pose.r);
        if (off < near && shown.picture.tell(i)) [best, near] = [i, off];
      }
      if (best < 0) return null;
      const pose = poseOf(best, ...ends, moment);
      return { mark: best, x: pose.x, y: pose.y };
    },
    hold(mark) {
      if (mark === (held?.mark ?? null)) return;
      held = mark === null ? null : { mark, start: performance.now() };
      wake();
    },
    awake(on) {
      watched = on;
      if (on) wake();
    },
    tip(x, y) {
      goal = { x: y * TIP * 0.6, y: x * TIP };
      if (solid) wake();
    },
    still(on) {
      still = on;
      inked = "";
      wake();
    },
    stop() {
      gone = true;
      cancelAnimationFrame(frame);
      clearTimeout(again);
      window.removeEventListener("scroll", onScroll);
      painter?.destroy();
      marks.remove();
      ink.remove();
    },
  };
}
