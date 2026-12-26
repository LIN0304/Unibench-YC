/*
 * The front door's picture in motion. The scroll says between which two
 * scenes the reader is; every block is drawn on its way from its place in
 * the one to its place in the other (blocks.ts), so the page is one movement
 * and not five pictures. It rests when nothing moves.
 */
import { LOCK, inkRgb01 } from "../lib/inks";
import { prefersReducedMotion } from "../lib/motion";
import {
  BLOCK,
  CELL,
  GLOW,
  DOT_FORM,
  LINE,
  TILE_FORM,
  batch,
  createPainter,
  lookFrom,
} from "../space/gl";
import type { Camera, Scene } from "../space/gl";
import { pacer } from "../space/pace";
import { createWriter, wide } from "../space/words";
import type { Word } from "../space/words";
import {
  EMBER,
  HOT,
  PRICES,
  RULE,
  SEAM,
  YEARS,
  clamp,
  dollars,
  formOn,
  leaders,
  lerp,
  luck,
  mix,
  models,
  percent,
  priceAt,
  scores,
  smooth,
  standsOf,
} from "./blocks";
import type { Ink, Look, Plan, Stand } from "./blocks";

const CREAM = inkRgb01(LOCK);
const n = models.length;
/** How long a followed link flies into the picture before its page opens. */
export const WARP_MS = 420;
const BUILD_MS = 900;
const RISE_MS = 620;
/** The leaders' names come once the last blocks land. */
const NAMES_AT = BUILD_MS + RISE_MS * 0.8;
const NAMES_MS = 360;
const SWAP_MS = 760;
const SWAY_MS = 20_000;

/**
 * The words leave early in the travel between two scenes and come late. They
 * are gone by a fifth of the way, where their scene stops holding still and
 * the scroll would carry them over the picture.
 */
export const seenAt = (off: number) =>
  1 - smooth(clamp(off > 0 ? (off - 0.07) / 0.13 : (-off - 0.14) / 0.28));
const travel = (part: number) => smooth(clamp((part - 0.14) / 0.72));
const ownTime = (t: number, i: number) =>
  t <= 0 || t >= 1 ? t : clamp(t * 1.5 - (i / n) * 0.32 - luck(i) * 0.18);
const outBack = (t: number) => 1 - (1 - t) ** 3 * (1 - 1.1 * t);

export interface Calls {
  /** How far down the page, in scenes. */
  at: () => number;
  /** Called with the place the picture shows, a moment behind the scroll. */
  /** Where the picture is, and where the page is: the picture follows it. */
  onMove: (place: number, target: number) => void;
}

export function createStage(
  host: HTMLElement,
  names: HTMLElement,
  pair: readonly number[],
  calls: Calls,
) {
  // Its own canvas each time: a context once let go does not come back.
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const painter = createPainter(canvas);
  if (!painter) return null;
  host.prepend(canvas);
  const writer = createWriter(names);
  const scene: Scene = {
    panels: batch(BLOCK, 4),
    walls: batch(LINE, 64),
    cells: batch(CELL, 2600),
    blocks: batch(BLOCK, n),
    large: batch(BLOCK, 8),
    threads: batch(LINE, n * 2 + 32),
    glows: batch(GLOW, n),
  };

  let plan: Plan | null = null;
  let test = 0;
  let stands: Stand[] = [];
  /** The first scene before the last change of test. */
  let before: Stand | null = null;
  let swapped = -1e9;
  let flags: { i: number; lift: number; shift: number }[] = [];
  let place = -1;
  let birth = 0;
  let frame = 0;
  let last = 0;
  let stirred = 0;
  let quiet = 0;
  let warp = 0;
  let warping = false;
  let hover = -1;
  let mouse: { x: number; y: number } | null = null;
  const lean = { x: 0, y: 0 };
  const lamp = { x: -1, y: -1 };
  const now = {
    at: new Float32Array(n * 3),
    size: new Float32Array(n * 3),
    pick: new Float32Array(n),
  };
  let camera = null as
    | (ReturnType<typeof lookFrom> & Pick<Camera, "window" | "wall">)
    | null;
  /** Where the stems start. */
  let floor = 0;

  const line = (
    to: "walls" | "threads",
    a: readonly number[],
    b: readonly number[],
    ink: Ink,
    alpha: number,
    width = 1,
    dash = 0,
  ) => {
    const { data, count } = scene[to];
    if (alpha < 0.012 || (count + 1) * LINE > data.length) return;
    data.set([...a, ...b, ...ink, alpha, width, dash], count * LINE);
    scene[to].count += 1;
  };

  const cameraOf = (look: Look, reach: number, haze: number) =>
    lookFrom(
      look.yaw,
      look.pitch,
      look.fov,
      look.zoom,
      plan!.size,
      look.centre,
      reach,
      haze,
    );
  const reachOf = ({ room }: Stand) => Math.hypot(room.w, room.h, room.d) * 0.8;

  /**
   * Names fly on poles over their blocks: above everything that stands under
   * the name, off every other name and pole, as low as that allows.
   */
  const raise = () => {
    const [stand] = stands;
    const view = plan!.views[0];
    const { project } = cameraOf(stand.look, reachOf(stand), 0);
    const tops = models.map((_, i) => {
      const k = i * 3;
      if (!stand.size[k]) return { x: -1e6, y: 1e6 };
      return project(
        stand.at[k],
        stand.at[k + 1] + stand.size[k + 1] / 2,
        stand.at[k + 2],
      );
    });
    // From both sides towards the middle, each name flying outwards: so a
    // pole never has to cross the name of another.
    const place = (list: number[]) => {
      const [boxes, poles]: number[][][] = [[], []];
      const off = (a: number[], b: number[], gap: number) =>
        a[0] >= b[2] + gap ||
        a[2] <= b[0] - gap ||
        a[1] >= b[3] ||
        a[3] <= b[1];
      const line = [...list].sort((a, b) => tops[a].x - tops[b].x);
      return line.flatMap((_, k) => {
        const i = k % 2 ? line[line.length - 1 - (k >> 1)] : line[k >> 1];
        const { x, y: top } = tops[i];
        const w = wide(nameOf(i), px());
        for (let lift = 18; top - lift > view.y + 10; lift += 4)
          for (const shift of k % 2 ? [0, -0.5, -1] : [-1, -0.5, 0]) {
            const y = top - lift;
            const left = x + shift * w;
            const box = [left - 2, y - 11, left + w + 2, y + 11];
            const pole = [x - 1, y + 11, x + 1, top];
            if (
              box[0] < view.x ||
              box[2] > plan!.size.w - 8 ||
              tops.some((p) => p.x > box[0] && p.x < box[2] && p.y < y + 17) ||
              !boxes.every((b) => off(box, b, 8) && off(pole, b, 1)) ||
              !poles.every((b) => off(box, b, 1))
            )
              continue;
            boxes.push(box);
            poles.push(pole);
            return [{ i, lift, shift }];
          }
        return [];
      });
    };
    // As many as find room together, the best first.
    const best = leaders(test, plan!.phone ? 4 : 6);
    for (let most = best.length; most; most -= 1) {
      flags = place(best.slice(0, most));
      if (flags.length === most) return;
    }
  };
  /** Names are a little larger where there is room for it. */
  const px = () => (plan!.phone ? 12 : 14);
  const nameOf = (i: number) =>
    `${models[i].name} ${percent(models[i].scores[test]!)}`;

  const pixels = pacer();
  const paint = (time: number) => {
    frame = 0;
    if (!plan || !stands.length) return;
    const still = prefersReducedMotion();
    const dt = Math.min(0.05, last ? (time - last) / 1000 : 0.016);
    last = time;
    if (pixels.frame(time))
      painter.resize(plan.size.w, plan.size.h, pixels.ratio());
    const ease = (rate: number) => (still ? 1 : 1 - Math.exp(-dt * rate));
    let moving = false;
    const toward = (from: number, to: number, rate: number, rest = 0.002) => {
      const next = from + (to - from) * ease(rate);
      if (Math.abs(to - next) < rest) return to;
      moving = true;
      return next;
    };

    const target = clamp(calls.at(), 0, stands.length - 1);
    if (place < 0) {
      place = target;
      birth = target > 0.4 ? -1e9 : time;
    }
    place = still ? Math.round(target) : toward(place, target, 10, 0.0008);
    calls.onMove(place, target);
    const from = Math.min(stands.length - 1, Math.floor(place));
    const next = Math.min(stands.length - 1, from + 1);
    const t = next === from ? 0 : travel(place - from);
    const [a, b] = [stands[from], stands[next]];
    const weight = (i: number) =>
      (i === from ? 1 - t : 0) + (i === next && next !== from ? t : 0);
    const nearest = t < 0.5 ? from : next;

    // It sways while someone looks at it, and rests when they do not.
    const round = weight(0) + weight(3) + weight(4);
    const awake = still
      ? 0
      : 1 - smooth(clamp((time - stirred - SWAY_MS) / 2500));
    quiet = toward(quiet, awake * round, 2);
    const { w, h } = plan.size;
    lean.x = toward(lean.x, mouse && !still ? mouse.x / w - 0.5 : 0, 4);
    lean.y = toward(lean.y, mouse && !still ? mouse.y / h - 0.5 : 0, 4);
    warp = warping ? clamp(warp + dt / (WARP_MS / 1000)) : 0;
    if (warping && warp < 1) moving = true;
    const look: Look = {
      yaw:
        lerp(a.look.yaw, b.look.yaw, t) +
        (Math.sin(time / 2800) * 1.8 + lean.x * 6) * quiet,
      pitch: Math.max(
        0,
        lerp(a.look.pitch, b.look.pitch, t) +
          (Math.cos(time / 3400) * 0.8 + lean.y * 5) * quiet,
      ),
      fov: lerp(a.look.fov, b.look.fov, t),
      zoom:
        Math.exp(lerp(Math.log(a.look.zoom), Math.log(b.look.zoom), t)) *
        Math.exp(2.4 * warp * warp),
      centre: {
        x: lerp(a.look.centre.x, b.look.centre.x, t),
        y: lerp(a.look.centre.y, b.look.centre.y, t),
      },
    };
    const haze = 0.3 * weight(0) + 0.36 * weight(3);
    camera = cameraOf(look, lerp(reachOf(a), reachOf(b), t), haze);
    const open = (d: "x" | "y" | "w" | "h" | "soft") =>
      lerp(a.window[d], b.window[d], t);
    camera.window = {
      x: open("x"),
      y: open("y"),
      w: open("w"),
      h: open("h"),
      soft: open("soft"),
    };
    const { project } = camera;

    // Every block, on its way.
    const age = time - birth;
    // The wall goes by slower than the room; its lamp follows the pointer,
    // and hangs behind the picture while there is none.
    const middle = {
      x: open("x") + open("w") / 2,
      y: open("y") + open("h") / 2,
    };
    if (lamp.x < 0 || still) Object.assign(lamp, middle);
    lamp.x = toward(lamp.x, mouse && !still ? mouse.x : middle.x, 3, 0.5);
    lamp.y = toward(lamp.y, mouse && !still ? mouse.y : middle.y, 3, 0.5);
    camera.wall = {
      // A chart with a honeycomb of its own needs no second one behind it.
      power: (1 - warp) * (1 - 0.86 * (weight(1) + weight(2))),
      seconds: still ? 0 : time / 1000,
      drift: { x: lean.x * 70 + look.yaw * 3, y: place * 190 + lean.y * 60 },
      lamp: { ...lamp, power: 1.15 },
      quiet: plan.phone ? { x: 0, y: open("y") } : { x: open("x"), y: 0 },
      waves: still
        ? []
        : [birth + NAMES_AT * 0.55, swapped].map((from) => ({
            ...middle,
            age: Math.max(0, time - from) / 1000,
          })),
    };
    const building = !still && age < NAMES_AT + NAMES_MS;
    const swap = still ? 1 : clamp((time - swapped) / SWAP_MS);
    if (building || swap < 1) moving = true;
    if (swap >= 1) before = null;
    const { blocks, threads, walls, glows, panels } = scene;
    blocks.count = threads.count = walls.count = 0;
    scene.cells!.count = scene.large!.count = 0;
    glows.count = panels.count = 0;
    const wild = Math.min(w, h) * 0.3;
    floor = -lerp(a.room.h, b.room.h, t) / 2;
    const pathAt = (i: number, own: number, d: number) => {
      const k = i * 3 + d;
      let start = a.at[k];
      if (before && from === 0)
        start = lerp(before.at[k], start, smooth(ownTime(swap, i)));
      return (
        lerp(start, b.at[k], smooth(own)) +
        Math.sin(own * Math.PI) *
          (luck(k + 900) - (d === 1 ? 0.25 : 0.5)) *
          (wild / look.zoom)
      );
    };
    const { tiles } = b;
    const closed = Boolean(tiles) && (from === next || t >= 1);
    for (let i = 0; i < n; i += 1) {
      const k = i * 3;
      const own = still ? Math.round(t) : ownTime(t, i);
      const share = smooth(own);
      const sides = [0, 1, 2].map((d) => {
        let start = a.size[k + d];
        if (before && from === 0)
          start = lerp(before.size[k + d], start, smooth(ownTime(swap, i)));
        return lerp(start, b.size[k + d], share);
      });
      const at = [0, 1, 2].map((d) => pathAt(i, own, d));
      if (building) {
        const own = clamp((age - (i / n) * BUILD_MS - luck(i) * 90) / RISE_MS);
        at[1] = lerp(floor, at[1], outBack(own));
        for (const d of [0, 1, 2]) sides[d] *= clamp(own * 5);
      }
      const form = formOn(own, a.form[i], b.form[i]);
      const round = clamp(form - 1);
      // As big as the dot it was or will be, so a swarm stays fine.
      const dot = (s: Stand) => (s.form[i] === DOT_FORM ? s.size[k] : 0);
      const most =
        Math.max(dot(a), dot(b)) || (plan.phone ? 7 : 11) / look.zoom;
      const across = Math.min(most, [...sides].sort((x, y) => x - y)[1]);
      for (const d of [0, 1, 2]) sides[d] = lerp(sides[d], across, round);
      now.at.set(at, k);
      now.size.set(sides, k);
      now.pick[i] = toward(now.pick[i], i === hover ? 1 : 0, 14);
      if (sides[0] < 0.2 || sides[1] < 0.2 || closed) continue;
      const pick = now.pick[i];
      const inkAt = (s: Stand) => [...s.ink.subarray(k, k + 3)] as Ink;
      const ink = mix(mix(inkAt(a), inkAt(b), share), CREAM, pick);
      const rim = lerp(a.rim, b.rim, smooth(clamp((own - 0.86) / 0.14)));
      const to = sides[0] * look.zoom > 90 ? scene.large! : blocks;
      if ((to.count + 1) * BLOCK > to.data.length) continue;
      to.data.set(
        [
          ...at,
          ...sides,
          ...ink,
          lerp(a.filled[i], b.filled[i], share),
          rim - 1,
          0,
          form,
          lerp(a.lay[i], b.lay[i], share),
        ],
        to.count * BLOCK,
      );
      to.count += 1;
      const stem = lerp(a.stem, b.stem, smooth(clamp(own * 2.4)));
      const foot = at[1] - sides[1] / 2;
      if (stem > 0.02 && foot - floor > 1)
        line(
          "threads",
          [at[0], floor, at[2]],
          [at[0], foot, at[2]],
          ink,
          stem * (models[i].recent ? 0.42 : 0.22) + pick * 0.4,
          models[i].recent ? 1.2 : 0.9,
        );
      const shine = models[i].recent ? 0.24 * (weight(0) + weight(1)) : 0;
      if (shine + pick > 0.02) {
        glows.data.set(
          [...at, sides[0] * 2.4, ...ink, Math.max(shine, pick * 0.4)],
          glows.count * GLOW,
        );
        glows.count += 1;
      }
      if (own > 0.03 && own < 0.97) {
        const tail = [0, 1, 2].map((d) =>
          pathAt(i, Math.max(0, own - 0.05), d),
        );
        line("threads", at, tail, ink, models[i].recent ? 0.42 : 0.16, 1.3);
      }
    }

    if (closed)
      for (const { at, side, ink } of tiles!) {
        blocks.data.set(
          [...at, side, side, side, ...ink, 1, -1, 0, TILE_FORM, 0],
          blocks.count * BLOCK,
        );
        blocks.count += 1;
      }

    /* The honeycomb: it lights in a wave, and round the pointer. */
    const near = mouse && !still ? mouse : null;
    for (const [stand, there] of [
      [a, 1 - t],
      [b, next === from ? 0 : t],
    ] as const) {
      if (there < 0.01) continue;
      const { data } = scene.cells!;
      const born =
        building && stand === stands[0] ? clamp(age / (BUILD_MS + RISE_MS)) : 1;
      for (const cell of stand.cells) {
        const lit = smooth(
          clamp((Math.min(there, born) * 1.6 - cell.late * 0.6) / 0.6),
        );
        let warm = 0;
        if (near) {
          const p = project(...cell.at);
          warm = clamp(1 - Math.hypot(p.x - near.x, p.y - near.y) / 120) ** 2;
        }
        const front =
          born < 1 ? clamp(1 - Math.abs(born * 1.25 - cell.late) * 7) : 0;
        const fill = (cell.fill + warm * 0.16 + front * 0.3) * lit;
        const rim = Math.min(1, cell.rim + warm * 0.6 + front * 0.5) * lit;
        if (fill + rim < 0.012 || (scene.cells!.count + 1) * CELL > data.length)
          continue;
        data.set(
          [
            ...cell.at,
            cell.half,
            ...mix(cell.ink, EMBER, Math.max(warm, front)),
            fill,
            rim,
            stand.facing,
          ],
          scene.cells!.count * CELL,
        );
        scene.cells!.count += 1;
      }
    }

    /* The floor and the walls of the first two scenes, and what they say. */
    const all: Word[] = [];
    const say = (
      key: string,
      text: string,
      p: { x: number; y: number },
      word: Partial<Word> & Pick<Word, "alpha">,
    ) =>
      all.push({
        key,
        text,
        x: p.x,
        y: p.y,
        shift: -0.5,
        tone: "tick",
        rank: 3,
        ...word,
      });
    const room = {
      w: lerp(a.room.w, b.room.w, t),
      h: lerp(a.room.h, b.room.h, t),
      d: lerp(a.room.d, b.room.d, t),
    };
    const [L, R, B, T, K, F] = [
      -room.w / 2,
      room.w / 2,
      -room.h / 2,
      room.h / 2,
      -room.d / 2,
      room.d / 2,
    ];
    const [one, two] = [weight(0), weight(1)];
    const kept = one + two + weight(2) * 0.36;
    if (kept > 0.01 && nearest < 3) {
      const word = (alpha: number) => smooth(clamp(alpha * 2 - 1));
      for (const share of [0, 0.5, 1]) {
        const y = lerp(B, T, share);
        // One quiet line across the back: the honeycomb is the ground.
        if (share) line("walls", [L, y, K], [R, y, K], RULE, 0.3 * one, 1, 2);
        else line("walls", [L, y, K], [L, y, F], RULE, 0.5 * (kept - one));
        say(`share:${share}`, `${share * 100}%`, project(L, y, F), {
          x: project(L, y, F).x - 8,
          shift: -1,
          alpha: word(Math.max(one, two)),
        });
      }
      for (const { text, at } of YEARS) {
        const x = L + at * room.w;
        say(`year:${text}`, text, project(x, B, F), {
          y: project(x, B, F).y + 15,
          alpha: word(one),
        });
      }
      const seam = L + SEAM * room.w;
      line("walls", [seam, B, K], [seam, B, F], EMBER, 0.6 * one, 1, 3);
      line("walls", [seam, B, F], [R, B, F], EMBER, 0.9 * one, 2);
      const middle = project((seam + R) / 2, B, F);
      say("new", "Last 3 months", middle, {
        y: middle.y + 15,
        tone: "title",
        alpha: word(one),
        rank: 2,
      });
      for (const usd of PRICES) {
        const z = (0.5 - priceAt(usd)) * room.d;
        const p = project(L, B, z);
        say(`usd:${usd}`, dollars(usd), p, { y: p.y + 16, alpha: word(two) });
      }
      const under = project(L, B, 0);
      say("title:usd", "Price for a million tokens written", under, {
        y: under.y + 38,
        tone: "title",
        alpha: word(two),
      });
      const top = project(L, T, F);
      say("title:share", "Hard maths solved", top, {
        x: top.x,
        y: top.y - 18,
        shift: 0,
        tone: "title",
        alpha: word(two),
      });

      // The same score, at both ends of the prices.
      const [old, new_] = pair.map((i) => [
        ...now.at.subarray(i * 3, i * 3 + 3),
      ]);
      if (two > 0.4) {
        const reach = now.size[pair[0] * 3] * 0.9;
        line(
          "threads",
          [new_[0], new_[1], new_[2] - reach],
          [old[0], old[1], old[2] + reach],
          HOT,
          word(two) * 0.75,
          1.6,
          4,
        );
        for (const i of pair) {
          const p = project(
            ...(now.at.subarray(i * 3, i * 3 + 3) as unknown as Ink),
          );
          const [name, usd] = [models[i].name, dollars(models[i].price!)];
          say(`pair:${i}`, name, p, {
            y: p.y - 28,
            tone: "name",
            px: px(),
            alpha: word(two),
            plate: true,
            rank: 1,
          });
          say(`cost:${i}`, usd, p, {
            y: p.y - 54,
            tone: "big",
            px: px() + 8,
            alpha: word(two),
            plate: true,
            rank: 1,
          });
        }
      }

      // Who leads, on poles.
      const up =
        word(one) *
        smooth(clamp((swap - 0.72) / 0.28)) *
        (still ? 1 : smooth(clamp((age - NAMES_AT) / NAMES_MS)));
      for (const [rank, { i, lift, shift }] of flags.entries()) {
        const k = i * 3;
        const top = now.at[k + 1] + now.size[k + 1] / 2;
        const foot = [now.at[k], top, now.at[k + 2]];
        const head = [now.at[k], top + (lift - 8) / look.zoom, now.at[k + 2]];
        line("threads", foot, head, HOT, 0.55 * up, 1);
        const p = project(foot[0], foot[1], foot[2]);
        say(`lead:${i}`, nameOf(i), p, {
          y: p.y - lift,
          shift,
          tone: "name",
          px: px(),
          alpha: up * (hover >= 0 ? 0.5 : 1),
          firm: true,
          rank: 1 + rank / 10,
        });
      }
      if (t > 0 || building || swap < 1) moving = true;
    }

    // The one under the pointer.
    const picking = calls.at();
    if (mouse && Math.abs(picking - Math.round(picking)) < 0.12)
      point(nearestTo(mouse.x, mouse.y, 16));
    else point(-1);
    if (hover >= 0) {
      const model = models[hover];
      const k = hover * 3;
      const p = project(
        now.at[k],
        now.at[k + 1] + now.size[k + 1] / 2,
        now.at[k + 2],
      );
      const score = model.scores[nearest === 0 ? test : 0];
      say(
        "pick",
        `${model.name}, ${score === null ? "no score" : percent(score)}${nearest === 1 && model.price ? `, ${dollars(model.price)}` : ""}`,
        p,
        {
          y: p.y - 16,
          tone: "pick",
          px: px(),
          alpha: now.pick[hover],
          rank: 0,
        },
      );
    }

    painter.draw(scene, camera);
    writer.write(all, w);
    if (moving || quiet > 0.004) wake(false);
    else last = 0;
  };
  const wake = (stir = true) => {
    if (stir) stirred = performance.now();
    if (!frame) frame = requestAnimationFrame(paint);
  };
  const point = (i: number) => {
    if (i === hover) return;
    hover = i;
    wake(false);
  };
  /** The block, or in the first scene the stem, nearest to a point. */
  const nearestTo = (x: number, y: number, room: number) => {
    const scene = Math.round(calls.at());
    if (!camera || scene === 2 || scene === 4) return -1;
    let [best, least] = [-1, room];
    for (let i = 0; i < n; i += 1) {
      const k = i * 3;
      if (now.size[k] < 0.5) continue;
      const half = now.size[k + 1] / 2;
      const [px, py, pz] = [now.at[k], now.at[k + 1], now.at[k + 2]];
      const top = camera.project(px, py + half, pz);
      const foot = camera.project(px, scene ? py - half : floor, pz);
      const far = Math.hypot(
        x - top.x,
        y - clamp(y, Math.min(top.y, foot.y), Math.max(top.y, foot.y)),
      );
      // Among equals the brighter one wins: it is the one looked for.
      const off = far - (models[i].recent ? 4 : 0);
      if (off < least) [least, best] = [off, i];
    }
    return best;
  };
  const seenAgain = () => {
    if (!document.hidden) wake();
  };
  document.addEventListener("visibilitychange", seenAgain);

  return {
    set(next: Plan, chosen: number) {
      const resized =
        !plan || plan.size.w !== next.size.w || plan.size.h !== next.size.h;
      if (stands.length && chosen !== test) {
        before = scores(test, next);
        swapped = performance.now();
      }
      [plan, test] = [next, chosen];
      if (resized) painter.resize(next.size.w, next.size.h, pixels.ratio());
      stands = standsOf(test, plan, pair);
      raise();
      wake();
    },
    wake: () => wake(),
    /** Where the pointer is on the picture, or null when it has left. */
    aim(at: { x: number; y: number } | null) {
      mouse = at;
      wake();
    },
    warp(on: boolean) {
      warping = on;
      wake();
    },
    /** For the tests: where a model's block stands on the screen. */
    where: (i: number) =>
      camera?.project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]),
    stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = -1;
      document.removeEventListener("visibilitychange", seenAgain);
      writer.clear();
      painter.dispose();
      canvas.remove();
    },
  };
}
export type Stage = NonNullable<ReturnType<typeof createStage>>;
