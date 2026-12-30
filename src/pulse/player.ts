/*
 * Plays a page's pictures of cells: those of one fly over into the next and
 * turn over to their colours, painted by the same two painters as the Pulse
 * film (solid.ts in Three.js where a graphics chip can carry it, the light
 * one everywhere else). The board tips a little with the scroll and towards
 * the pointer, and a band of light passes over it now and then; left alone it
 * lies flat, and a picture at rest draws nothing. The Leaderboard and every
 * simple page play with it.
 */
import { lockFrame } from "../lib/crystal";
import { pacer } from "../space/pace";
import { carries, insists } from "./carries";
import { onIcons } from "./icons";
import { createPainter } from "./marks";
import type { Painter } from "./marks";
import { Pen } from "./pen";
import {
  MARKS,
  STRIDE,
  Sheet,
  between,
  clamp,
  distanceOf,
  poseOf,
  span,
} from "./sheet";
import type { Moment } from "./sheet";

/** The cells fly this long; the picture's own clock starts on the way. */
export const FLY = 950;
const CLOCK = [520, 1500] as const;
/** New colours in the same places take this long. */
const TINT = 240;
/** After this long without the solid painter, the light one starts. */
const PATIENCE = 900;
const FADE = 400;
/** A band of light takes this long, and comes back after this long. */
const GLINT = 1400;
const AGAIN = 7000;
/** How far the board tips, in radians. */
const TIP = 0.05;

type Ink = (pen: Pen, v: number, c: number, held: number | null) => void;
/** One picture: where every cell stands, and the ink under and over them. */
export interface Scene {
  h: number;
  sheet: Sheet;
  /**
   * Ruled under the cells, and written over them: `v` is how far the picture
   * has come, `c` its own clock, both 0 to 1.
   */
  under?: Ink;
  over?: Ink;
  /** When its clock starts and ends, in ms from the start of the move. */
  clock?: readonly [number, number];
  /**
   * The page holds the clock in its own hand: where it stands, 0 to 1, and
   * whether it runs, or stands and waits for the reader. `nudge` the player
   * when it is set.
   */
  hand?: { at: () => number; going: () => boolean; waits: () => boolean };
  /** Once they stand, the cells go on to here, for `fly` ms. */
  then?: { sheet: Sheet; fly: number };
  /**
   * Cells that move by themselves: writes their places after so many seconds.
   * On a ball they also face away from its middle.
   */
  live?: (seconds: number, data: Float32Array) => void;
  ball?: { x: number; y: number; r: number };
  /** Something, where the cell can be pointed at. */
  tell: (mark: number) => unknown;
}
export interface Hit {
  mark: number;
  x: number;
  y: number;
}
/** The cells fly there, or are there at once, or only change their colours. */
export type How = "fly" | "stand" | "tint";
export interface Player {
  /** `w` is the picture's own width, `zoom` how much larger it is shown. */
  show(scene: Scene, w: number, how?: How, zoom?: number): void;
  replay(): void;
  /** Draws once more: the page has set the clock. */
  nudge(): void;
  /** The mark within `reach` of a point of the picture, or null. */
  find(x: number, y: number, reach?: number): Hit | null;
  hold(mark: number | null): void;
  /** Whether someone is looking: only then does it move by itself. */
  awake(on: boolean): void;
  /** Where the pointer is, from -1 to 1 on both sides of the middle. */
  tip(x: number, y: number): void;
  still(on: boolean): void;
  stop(): void;
}

/** From one sheet to the next. */
interface Leg {
  ends: [Float32Array, Float32Array];
  turn: number;
  start: number;
  fly: number;
  clock: readonly [number, number];
  /** How far the board swings on the way. */
  sway: number;
  /** How much of a ball its marks leave from, and arrive on. */
  ball: readonly [number, number];
}

export function createPlayer(
  box: HTMLElement,
  plane: HTMLElement,
  /** Ground round the picture. */
  pad = { x: 0, y: 0 },
): Player {
  const canvasOf = () => {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    return canvas;
  };
  let marks = canvasOf();
  const ink = canvasOf();
  box.prepend(marks);
  plane.prepend(ink);
  const pen = new Pen(ink.getContext("2d")!);
  const pace = pacer();
  let painter: Painter | null = null;
  let solid = false;
  let gone = false;
  let shown: { scene: Scene; w: number; zoom: number } | null = null;
  let was: Scene | null = null;
  let from = new Sheet();
  let leg: Leg | null = null;
  /** The one that follows, and whether this picture is on its last. */
  let next: (() => Leg) | null = null;
  let loaded = false;
  let shows = 0;
  let high = 0;
  let ratio = 0;
  let full = 1;
  let frame = 0;
  let last = 0;
  let seconds = 0;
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

  /** The sheet, moved by the ground round it. */
  const set = (sheet: Sheet) => {
    const { data } = sheet;
    if (pad.x || pad.y)
      for (let at = 0; at < data.length; at += STRIDE) {
        data[at] += pad.x;
        data[at + 1] += pad.y;
      }
    return sheet;
  };
  const size = () => {
    if (!shown || !leg) return;
    const { scene, zoom } = shown;
    const w = shown.w + pad.x * 2;
    const dense = Math.min(3, window.devicePixelRatio || 1);
    const sharp = (dense * pace.ratio()) / Math.min(2, dense);
    // Never shorter than the picture that is still leaving.
    const leaving = performance.now() - leg.start < leg.fly ? (was?.h ?? 0) : 0;
    const h = Math.max(scene.h, leaving) + pad.y * 2;
    if (sharp === ratio && h === high) return;
    [ratio, high, full] = [sharp, h, dense * zoom];
    inked = "";
    for (const one of [marks, ink]) {
      one.style.width = `${w * zoom}px`;
      one.style.height = `${h * zoom}px`;
    }
    painter?.resize(w, h, ratio * zoom);
    painter?.plain?.(ratio < 0.7 * Math.min(2, dense));
    ink.width = Math.round(w * full);
    ink.height = Math.round(h * full);
  };

  const draw = (now: number) => {
    frame = 0;
    if (!shown || !painter || !leg || document.hidden) return;
    const gap = Math.min(64, Math.max(0, now - last));
    last = now;
    while (next && (still || now - leg.start > leg.fly + 260)) {
      leg = next();
      next = null;
      loaded = false;
    }
    const { scene, w, zoom } = shown;
    const time = still ? Infinity : now - leg.start;
    const t = clamp(time / leg.fly);
    const { hand } = scene;
    const clock = hand ? hand.at() : span(time, ...leg.clock);
    size();
    const goes = !still && watched && (!hand || hand.going());
    const alive = Boolean((scene.live || hand) && goes);
    if (scene.live && (alive || !loaded)) {
      if (alive) seconds += gap / 1000;
      scene.live(seconds, leg.ends[1]);
      loaded = false;
    }
    if (!loaded) painter.load(...leg.ends);
    loaded = true;
    const ease = 1 - Math.exp(-gap / 150);
    push *= Math.exp(-gap / 190);
    lies.x += (goal.x + push - lies.x) * ease;
    lies.y += (goal.y - lies.y) * ease;
    const tips =
      Math.abs(goal.x + push - lies.x) + Math.abs(goal.y - lies.y) > 4e-4 ||
      Math.abs(push) > 4e-4;
    if (!tips) [lies.x, lies.y] = [goal.x, goal.y];
    const move = solid && !still ? Math.sin(Math.PI * t) ** 2 * leg.sway : 0;
    const side = shows % 2 ? 1 : -1;
    const swing = {
      x: -0.2 * move + (solid && !still ? lies.x : 0),
      y: side * 0.34 * move + (solid && !still ? lies.y : 0),
      z: -140 * move,
    };
    const { ball } = scene;
    const look = {
      ...{ t, clockA: 1, clockB: clock, turnA: 0.01, turnB: leg.turn },
      ...{ phase: 0, lean: 0, dive: false, rise: 1, time: 0, spin: 0 },
      swing,
      light: -2.2 + (still ? 0 : lies.y * 4),
      glint:
        still || now < shone ? 9 : -0.1 + 1.6 * clamp((now - shone) / GLINT),
      pivot: { x: w / 2 + pad.x, y: high / 2 },
      ball:
        ball || was?.ball
          ? { ...(ball ?? was!.ball!), from: leg.ball[0], to: leg.ball[1] }
          : undefined,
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
    plane.style.transformOrigin = `50% ${(high / 2) * zoom}px`;
    plane.style.transform = turned
      ? `perspective(${distanceOf(w + pad.x * 2, high) * zoom}px) translateZ(${(swing.z * zoom).toFixed(1)}px) rotateX(${(-swing.x).toFixed(4)}rad) rotateY(${swing.y.toFixed(4)}rad)`
      : "";
    const busy = Boolean(held && !still && now - held.start < 420);
    // What waits for the reader beats, though no clock runs.
    const beats = goes && hand?.waits();
    // Lines make room for cells that move without a clock, too.
    const parts = alive && !hand && scene.under;
    const state = [
      ...[shows, leg.start, t, clock, held?.mark],
      (busy || beats || parts) && now,
    ].join();
    if (state !== inked) {
      inked = state;
      write(look, now);
    }
    if (still) return;
    if (!insists() && pace.frame(now)) ratio = 0;
    const shines = now < shone + GLINT;
    const done = Math.max(leg.fly, leg.clock[1]) + 60;
    if (next || time < done || busy || shines || alive || (solid && tips))
      wake();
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
    if (!shown || !leg) return;
    const { g } = pen;
    const { scene, zoom } = shown;
    const { t, clockB } = look;
    const { ends } = leg;
    g.setTransform(full, 0, 0, full, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, ink.width / full, ink.height / full);
    pen.ratio = full / zoom;
    const at = (paint: () => void) => {
      g.save();
      g.translate(pad.x, pad.y);
      paint();
      g.restore();
      g.globalAlpha = 1;
    };
    const mark = held?.mark ?? null;
    const come = leg.sway ? span(t, 0.5, 1) : 1;
    if (was && leg.sway && t < 0.35) {
      pen.seen = 1 - span(t, 0, 0.3);
      at(() => was!.under?.(pen, 1, 1, null));
    }
    pen.seen = 1;
    at(() => scene.under?.(pen, come, clockB, mark));
    if (scene.under || was?.under) {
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
    }
    at(() => scene.over?.(pen, come, clockB, mark));
    if (held) {
      const pose = poseOf(held.mark, ...ends, look);
      const shut = still ? 1 : clamp((now - held.start) / 420);
      lockFrame(g, pose.x, pose.y, Math.max(pose.r * 1.5, 15), {
        shut: 1 - (1 - shut) ** 3,
        hot: -1,
        up: true,
      });
    }
  };
  const wake = () => {
    if (!gone) frame ||= requestAnimationFrame(draw);
  };

  /** Where every mark is now, as a sheet of its own: a move can turn round. */
  const caught = () => {
    const sheet = new Sheet();
    if (!shown || !leg || !moment) return sheet;
    const { ends } = leg;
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
  const go = (how: How) => {
    const { scene } = shown!;
    const { sheet, then, clock = CLOCK } = scene;
    const now = performance.now();
    // Cells on their way still get there in their own time.
    const left = leg ? leg.start + leg.fly - now : 0;
    const fly = how === "tint" ? Math.max(TINT, left) : FLY;
    const start = how === "stand" ? now - 1e6 : now;
    const own = Number(Boolean(scene.ball));
    const before = how === "fly" ? Number(Boolean(was?.ball)) : own;
    const legOf = (a: Sheet, b: Sheet, rest: Partial<Leg>): Leg => {
      const ends = between(a, b);
      // A cell that is new here comes in with the face it will turn over from.
      for (let i = 0; i < MARKS; i += 1) {
        const when = i * STRIDE + 8;
        if (!a.has(i) && ends[1][when] >= 0) ends[0][when] = 9;
      }
      return {
        ...{ ends, turn: b.turn, start, fly, clock },
        ...{ sway: how === "fly" ? 1 : 0, ball: [before, own] },
        ...rest,
      };
    };
    // Nothing starts over for a change of colour.
    const ready = how === "tint" ? { clock: [-2, -1] as const } : {};
    next = null;
    if (then && how === "fly") {
      leg = legOf(from, sheet, { clock: [FLY, FLY + 1] });
      next = () =>
        legOf(sheet, then.sheet, {
          ...{ start: performance.now(), fly: then.fly },
          ...{ clock: [0, then.fly], sway: 0.35 },
        });
    } else leg = legOf(from, then?.sheet ?? sheet, ready);
    loaded = false;
    inked = "";
    shows += 1;
    if (how === "fly") shone = now + FLY * 0.8;
    if (how === "stand") shone = start;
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

  const take = (canvas: HTMLCanvasElement, made: Painter) => {
    const [old, under] = [painter, marks];
    [painter, marks, ratio, loaded] = [made, canvas, 0, false];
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
      if (leg && leg.sway) {
        leg.start = performance.now();
        shone = leg.start + FLY * 0.8;
      }
    }
    wake();
  };
  const light = () => {
    if (!painter && !gone) take(marks, createPainter(marks));
  };
  if (carries()) {
    const late = setTimeout(light, PATIENCE);
    void import("./solid")
      .then(({ createSolid }) => {
        clearTimeout(late);
        if (gone) return;
        const canvas = canvasOf();
        const made = createSolid(canvas, 44);
        solid = true;
        take(canvas, made);
      })
      .catch((error) => {
        console.warn("The solid picture is not available:", error);
        solid = false;
        light();
      });
  } else light();
  const deaf = onIcons(() => {
    inked = "";
    wake();
  });

  return {
    show(scene, w, how = "fly", zoom = 1) {
      // Another width is another layout, not another picture: it just stands.
      const resized = shown && (shown.w !== w || shown.zoom !== zoom);
      if (resized) [how, ratio] = ["stand", 0];
      if (how !== "tint") was = how === "stand" ? null : (shown?.scene ?? null);
      from = how === "stand" ? new Sheet() : caught();
      set(scene.sheet);
      if (scene.then) set(scene.then.sheet);
      shown = { scene, w, zoom };
      if (how !== "tint") held = null;
      go(how);
    },
    replay() {
      if (!shown) return;
      held = null;
      was = null;
      from = new Sheet();
      go("fly");
    },
    nudge() {
      loaded = false;
      wake();
    },
    find(x, y, reach = 22) {
      if (!shown || !leg || !moment) return null;
      let [best, near] = [-1, reach];
      for (let i = 0; i < MARKS; i += 1) {
        const pose = poseOf(i, ...leg.ends, moment);
        if (pose.alpha * pose.r < 0.5) continue;
        const off = Math.max(0, Math.hypot(pose.x - x, pose.y - y) - pose.r);
        if (off < near && shown.scene.tell(i)) [best, near] = [i, off];
      }
      if (best < 0) return null;
      const pose = poseOf(best, ...leg.ends, moment);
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
      deaf();
      cancelAnimationFrame(frame);
      clearTimeout(again);
      window.removeEventListener("scroll", onScroll);
      painter?.destroy();
      marks.remove();
      ink.remove();
    },
  };
}
