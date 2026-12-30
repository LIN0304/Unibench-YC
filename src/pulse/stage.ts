/*
 * The film's engine. The page is one long scroll with a picture pinned behind
 * it, and the scroll is the clock: every beat (beats.ts) begins when its card
 * comes in at the bottom, the marks move over to its scene, and then its own
 * clock runs until the next card. Scrolling back plays it backwards. The
 * picture follows a moment behind the finger and rests when nothing moves.
 */
import { lockFrame } from "../lib/crystal";
import { pacer } from "../space/pace";
import { beats } from "./beats";
import { carries, insists } from "./carries";
import { onIcons } from "./icons";
import { createPainter } from "./marks";
import type { Painter } from "./marks";
import { Pen } from "./pen";
import { buildScene } from "./scenes";
import type { Choice, Room, Scene, SceneId, Told } from "./scenes";
import { MARKS, between, clamp, distanceOf, lerp, poseOf, span } from "./sheet";
import type { Moment } from "./sheet";

export interface Parts {
  /** The pinned picture; its two canvases go in here. */
  pin: HTMLElement;
  /** One for each beat, in order; its top is where its card begins. */
  steps: HTMLElement[];
}
export interface Heard {
  /** The beat that is read now. */
  onBeat(at: number): void;
  /** What the counter says; empty where the scene has none. */
  onDate(text: string): void;
  /** How far the film has come, 0 to 1. */
  onWay(share: number): void;
}
export interface Picked extends Told {
  x: number;
  y: number;
}
export interface Stage {
  /** The layout or the choice has changed. */
  set(room: Room, choice: Choice): void;
  wake(): void;
  /** The mark at a point, held in the frame until the page moves on. */
  pick(x: number, y: number): Picked | null;
  drop(): void;
  still(on: boolean): void;
  stop(): void;
}

/** A move takes this part of a screen; then the beat's own clock runs. */
export const MOVE = 0.5;
const HOLD = 0.42;
/** The picture is this many ms behind the finger. */
const BEHIND = 80;
/** A chosen exam rearranges the marks in this time. */
const SWAP = 900;
/** Marks that travel are on the way this long; nothing else moves alone. */
const JOURNEY = 9000;
/** Without a scroll or a tap for this long, even they rest. */
const REST = 30_000;
/** The solid picture is waited for this long before the light one stands in. */
const PATIENCE = 1500;
const FADE = 500;

/** Where the film is at a scroll: the beat, its move and its clock. */
export function momentAt(starts: readonly number[], high: number, y: number) {
  let beat = 0;
  while (beat + 1 < starts.length && starts[beat + 1] <= y) beat += 1;
  // Beats that share a scene share its way in.
  let first = beat;
  while (first > 0 && beats[first - 1].scene === beats[beat].scene) first -= 1;
  const t = first === 0 ? 1 : clamp((y - starts[first]) / (MOVE * high));
  const from = starts[beat] + (beat ? HOLD * high : 0);
  const to = (starts[beat + 1] ?? starts[beat] + 2 * high) - 0.04 * high;
  const [c0, c1] = beats[beat].clock;
  return {
    ...{ beat, first, t },
    clock: lerp(c0, c1, clamp((y - from) / Math.max(1, to - from))),
    /** Screens since the beat began. */
    since: (y - starts[beat]) / high,
  };
}

export function createStage(parts: Parts, heard: Heard): Stage {
  const { pin, steps } = parts;
  const sheetOf = (name: string) => {
    const canvas = document.createElement("canvas");
    canvas.className = name;
    canvas.setAttribute("aria-hidden", "true");
    return canvas;
  };
  let marks = sheetOf("film-marks");
  const ink = sheetOf("film-ink");
  pin.prepend(marks, ink);
  let painter: Painter | null = null;
  /** The cells are solid things here, and the board turns with the camera. */
  let solid = false;
  let gone = false;
  const pen = new Pen(ink.getContext("2d")!);
  const pace = pacer();
  const insisting = insists();
  let room: Room | null = null;
  let choice: Choice | null = null;
  let scenes = new Map<SceneId, Scene>();
  let starts: number[] = [];
  let high = 1;
  let loaded = "";
  let ends: [Float32Array, Float32Array] | null = null;
  let at = window.scrollY;
  let last = 0;
  let frame = 0;
  let born = 0;
  let still = false;
  let ratio = 0;
  let active = performance.now();
  let said = { beat: -1, date: "?", way: -1 };
  let swap: { from: Scene; id: SceneId; start: number } | null = null;
  let held: { mark: number; start: number } | null = null;
  let moment: Moment | null = null;
  /** How far the board sways now, 0 to 1, and what the ink last showed. */
  let sway = 0;
  let spun = 0;
  let inked = "";

  const scene = (id: SceneId) => {
    let own = scenes.get(id);
    if (!own) scenes.set(id, (own = buildScene(id, room!, choice!)));
    return own;
  };
  const size = () => {
    const full = Math.min(3, window.devicePixelRatio || 1);
    const next = (full * pace.ratio()) / Math.min(2, full);
    if (!room || next === ratio) return;
    ratio = next;
    inked = "";
    painter?.resize(room.w, room.h, ratio);
    if (ratio < 0.7 * Math.min(2, full)) painter?.plain?.(true);
    ink.width = Math.round(room.w * full);
    ink.height = Math.round(room.h * full);
  };

  const draw = (now: number) => {
    frame = 0;
    if (!room || !choice || document.hidden || !painter) return;
    const gap = Math.min(64, Math.max(0, now - last));
    last = now;
    const goal = window.scrollY;
    const far = goal - at;
    if (still || Math.abs(far) < 0.3) at = goal;
    else {
      // A jump lands near its end and comes in from there.
      if (Math.abs(far) > 2.5 * high) at = goal - Math.sign(far) * high * 0.6;
      at += (goal - at) * (1 - Math.exp(-gap / BEHIND));
    }
    const here = momentAt(starts, high, at);
    const beat = beats[here.beat];
    const b = scene(beat.scene);
    const before = here.first ? beats[here.first - 1] : null;
    let a = before ? scene(before.scene) : b;
    let t = still && here.t > 0 ? 1 : here.t;
    const clockB = still ? beat.clock[1] : here.clock;
    let clockA = before?.clock[1] ?? 0;
    let key = `${before?.scene}>${beat.scene}`;

    if (swap && (swap.id !== beat.scene || t < 1 || still)) swap = null;
    if (swap) {
      a = swap.from;
      clockA = clockB;
      t = clamp((now - swap.start) / SWAP);
      key = `swap>${swap.start}`;
      if (t >= 1) swap = null;
    }
    if (key !== loaded) {
      loaded = key;
      ends = between(a.sheet, b.sheet);
      painter.load(...ends);
    }
    size();
    born ||= now;
    // Ribbons that flow and a landscape that breathes move on their own.
    const travels =
      beat.scene.startsWith("holders") || b.sheet.lean > 0 || b.sheet.spin > 0;
    const rise = still ? 1 : clamp((now - born) / 1900);
    const resting = now - active > REST;
    const lean = lerp(a.sheet.lean, b.sheet.lean, t * t * (3 - 2 * t));
    // The board turns with a move, tips with the speed of the scroll and
    // sways a little while someone is there; a held cell stands still.
    const alive = solid && !still && !resting && !held;
    sway += ((alive ? 1 : 0) - sway) * (1 - Math.exp(-gap / 420));
    if (!alive && sway < 0.004) sway = 0;
    const move = Math.sin(Math.PI * t) ** 2 * (swap ? 0.7 : 1);
    const side = here.first % 2 ? 1 : -1;
    const speed = still ? 0 : clamp((goal - at) / high, -0.5, 0.5);
    const swing =
      solid && !still
        ? {
            x:
              -0.32 * move * (b.sheet.dive ? 0 : 1) -
              speed * 0.34 +
              Math.sin(now / 2900) * 0.022 * sway,
            y:
              side * move * (b.sheet.dive ? 0.16 : 0.55) +
              Math.sin(now / 3700) * (0.045 + 0.05 * lean) * sway,
            z: -room.h * 0.2 * move,
          }
        : { x: 0, y: 0, z: 0 };
    // A board that spins is wound back while its marks leave or arrive.
    if (t === 1 && b.sheet.spin && !still && !resting)
      spun = (spun + (b.sheet.spin * gap) / 60_000) % (Math.PI * 2);
    const wound = spun > Math.PI ? spun - Math.PI * 2 : spun;
    const hub = b.sheet.lean ? b.sheet.hub : a.sheet.hub;
    const look = {
      ...{ t, clockA, clockB, swing, lean },
      ...{ turnA: a.sheet.turn, turnB: b.sheet.turn },
      phase: still ? 0.4 : (now / JOURNEY) % 1,
      dive: b.sheet.dive,
      // The lamp walks a little round the picture with the scroll.
      light: -2.2 + Math.sin((at / high) * 0.8) * 0.45,
      glint: still ? 9 : lerp(-0.1, 1.5, span(here.since, 0.5, 0.95)),
      pivot: { x: room.w / 2, y: room.h * hub },
      spin:
        wound * lerp(a.sheet.spin && 1, b.sheet.spin && 1, t * t * (3 - 2 * t)),
      rise,
      time: still ? 0 : now / 900,
      held: held?.mark ?? -1,
      up: held
        ? still
          ? 1
          : 1 - (1 - clamp((now - held.start) / 420)) ** 3
        : 0,
    };
    moment = look;
    painter.draw(look);

    // The words lie on the board: they turn with it, in the same perspective.
    const turned = Math.abs(swing.x) + Math.abs(swing.y) > 1e-4;
    ink.style.transform = turned
      ? `perspective(${distanceOf(room.w, room.h)}px) translateZ(${swing.z.toFixed(1)}px) rotateX(${(-swing.x).toFixed(4)}rad) rotateY(${swing.y.toFixed(4)}rad)`
      : "";
    const shows = [loaded, t, clockA, clockB, held && now].join();
    if (shows !== inked) {
      inked = shows;
      write(a, b, look);
    }
    const busy = Boolean(
      held && (now - held.start < 420 || now - active < REST),
    );

    // A card is read once its words stand in the picture.
    const reads = here.since < 0.25 && here.beat ? here.beat - 1 : here.beat;
    if (reads !== said.beat) heard.onBeat((said.beat = reads));
    const date = (t > 0.5 || a === b ? b : a).date?.(t > 0.5 ? clockB : clockA);
    if ((date ?? "") !== said.date) heard.onDate((said.date = date ?? ""));
    const way = clamp(at / Math.max(1, starts.at(-1)! + 1.4 * high));
    if (Math.abs(way - said.way) > 0.0005) heard.onWay((said.way = way));

    if (still) return;
    if (!insisting && pace.frame(now)) ratio = 0;
    if (
      at !== goal ||
      swap ||
      busy ||
      rise < 1 ||
      sway ||
      (travels && !resting)
    )
      wake();
  };
  /** Lines, words and the frame round a held cell. */
  const write = (a: Scene, b: Scene, look: Moment) => {
    if (!room) return;
    const { t, clockA, clockB } = look;
    const { g } = pen;
    const full = Math.min(3, window.devicePixelRatio || 1);
    g.setTransform(full, 0, 0, full, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, room.w, room.h);
    if (t < 0.4 && a !== b) {
      pen.seen = 1 - span(t, 0, 0.35);
      a.draw(pen, 1, clockA);
    }
    pen.seen = 1;
    b.draw(pen, t, clockB);
    g.globalAlpha = 1;
    if (held && ends) {
      const now = performance.now();
      const pose = poseOf(held.mark, ...ends, look);
      const shut = still ? 1 : clamp((now - held.start) / 420);
      lockFrame(g, pose.x, pose.y, Math.max(pose.r * 1.5, 19), {
        shut: 1 - (1 - shut) ** 3,
        hot: still ? -1 : Math.floor(now / 170) % 6,
        up: true,
      });
    }
  };
  const wake = () => {
    frame ||= requestAnimationFrame(draw);
  };
  const awake = () => {
    active = performance.now();
    wake();
  };

  /** A painter takes the picture over; an earlier one fades out under it. */
  const take = (canvas: HTMLCanvasElement, next: Painter) => {
    const [was, under] = [painter, marks];
    [painter, marks, ratio, loaded] = [next, canvas, 0, ""];
    if (!canvas.isConnected) under.after(canvas);
    if (was) {
      canvas.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
      setTimeout(() => {
        was.destroy();
        under.remove();
      }, FADE);
    } else if (under !== canvas) under.remove();
    awake();
  };
  // A company's mark that arrives late is drawn as soon as it is there.
  const deaf = onIcons(() => {
    inked = "";
    awake();
  });
  const light = () => {
    if (!painter && !gone) take(marks, createPainter(marks));
  };
  if (carries()) {
    const late = setTimeout(light, PATIENCE);
    void import("./solid")
      .then(({ createSolid }) => {
        clearTimeout(late);
        if (gone) return;
        const canvas = sheetOf("film-marks");
        const next = createSolid(canvas);
        solid = true;
        pen.ground = "#0e0a06";
        take(canvas, next);
      })
      .catch((error) => {
        console.warn("The solid picture is not available:", error);
        solid = false;
        light();
      });
  } else light();

  return {
    set(next, chosen) {
      const changed =
        room &&
        choice &&
        (chosen.exam !== choice.exam || chosen.refused !== choice.refused);
      const old = scenes;
      const same = room && next.w === room.w && next.h === room.h && !changed;
      if (!room || next.w !== room.w || next.h !== room.h) ratio = 0;
      const known = said.beat < 0 ? null : beats[said.beat].scene;
      room = next;
      const more = choice?.releases !== chosen.releases;
      choice = chosen;
      high = steps[0].offsetHeight / (beats[0].long ?? 1) || window.innerHeight;
      const top =
        pin.parentElement!.getBoundingClientRect().top + window.scrollY;
      starts = steps.map((step, i) => (i ? top + step.offsetTop - high : 0));
      if (!same || more) {
        scenes = new Map();
        loaded = "";
        held = null;
        const from = known && changed ? old.get(known) : null;
        if (from && !still)
          swap = { from, id: known!, start: performance.now() };
      }
      awake();
    },
    wake: awake,
    pick(x, y) {
      held = null;
      awake();
      if (!ends || !moment || moment.lean > 0.05 || !room) return null;
      let [best, near] = [-1, 26];
      for (let i = 0; i < MARKS; i += 1) {
        const { x: mx, y: my, r, alpha } = poseOf(i, ...ends, moment);
        if (alpha * r < 0.5) continue;
        const off = Math.max(0, Math.hypot(mx - x, my - y) - r);
        if (off < near) [best, near] = [i, off];
      }
      if (best < 0) return null;
      const id = beats[Math.max(0, said.beat)].scene;
      const told = scenes.get(id)?.tell(best);
      if (!told) return null;
      held = { mark: best, start: performance.now() };
      const pose = poseOf(best, ...ends, moment);
      return { ...told, x: pose.x, y: pose.y };
    },
    drop() {
      if (held) wake();
      held = null;
    },
    still(on) {
      still = on;
      wake();
    },
    stop() {
      deaf();
      cancelAnimationFrame(frame);
      frame = 0;
      room = null;
      gone = true;
      painter?.destroy();
      marks.remove();
      ink.remove();
    },
  };
}
