/*
 * The front door's picture in motion. The scroll says between which two
 * scenes the reader is; every column is drawn on its way from its place in
 * the one to its place in the other (blocks.ts), under one camera that never
 * cuts. The picture follows the scroll on a spring, and rests when nothing
 * moves.
 */
import { markUrl } from "../components/CompanyMark";
import { LOCK, inkRgb01 } from "../lib/inks";
import { prefersReducedMotion } from "../lib/motion";
import { BLOCK, LINE, batch, createPainter, lookFrom } from "../space/gl";
import type { Camera, Scene } from "../space/gl";
import { pacer } from "../space/pace";
import { OVER, createWriter, wide } from "../space/words";
import type { Word } from "../space/words";
import {
  EMBER,
  HOT,
  PRICES,
  ROOM,
  RULE,
  SEAM,
  YEARS,
  along,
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
type Pair = [number, number];
const n = models.length;
/** How long a followed link flies into the picture before its page opens. */
export const WARP_MS = 420;
const BUILD_MS = 760;
const RISE_MS = 1100;
/** The leaders' names come once the last columns stand. */
const NAMES_AT = BUILD_MS + RISE_MS * 0.55;
const NAMES_MS = 420;
const SWAP_MS = 900;
const SWAY_MS = 20_000;
/** How long the picture takes to catch up with the scroll, in seconds. */
const FOLLOW = 0.15;

/**
 * One scene's words leave, and the next one's come in the same place, while
 * both hold still (front.css). The two never lie over each other, and the
 * reader is never left without either.
 */
export const seenAt = (off: number) =>
  1 - smooth(clamp(off > 0 ? (off - 0.14) / 0.3 : (-off - 0.24) / 0.3));
const travel = (part: number) => {
  const t = clamp((part - 0.12) / 0.76);
  // Slow at both ends and flat in between: no moment where it lurches.
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const ownTime = (t: number, i: number) =>
  t <= 0 || t >= 1 ? t : clamp(t * 1.5 - (i / n) * 0.32 - luck(i) * 0.18);
const outExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-9 * t));

export interface Calls {
  /** How far down the page, in scenes. */
  at: () => number;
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
    panels: batch(BLOCK, 1),
    walls: batch(LINE, 8),
    blocks: batch(BLOCK, n),
    large: batch(BLOCK, 8),
    threads: batch(LINE, n + 32),
  };

  let plan: Plan | null = null;
  let test = 0;
  let stands: Stand[] = [];
  /** The first scene before the last change of test. */
  let before: Stand | null = null;
  let swapped = -1e9;
  let flags: { i: number; lift: number; shift: number }[] = [];
  let place = -1;
  let speed = 0;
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
  const lamp = { x: 0, z: 0, power: 0 };
  const now = {
    at: new Float32Array(n * 3),
    size: new Float32Array(n * 3),
    pick: new Float32Array(n),
  };
  let camera = null as
    | (ReturnType<typeof lookFrom> & Pick<Camera, "floor">)
    | null;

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

  const cameraOf = (look: Look, haze: number) =>
    lookFrom(
      look.yaw,
      look.pitch,
      look.fov,
      look.zoom,
      plan!.size,
      look.centre,
      ROOM.w * 0.62,
      haze,
      look.aim,
    );
  /** Where a point of the picture lies on the floor. */
  const onFloor = (x: number, y: number) => {
    const { view } = camera!;
    const [cx, cy] = [(x / plan!.size.w) * 2 - 1, 1 - (y / plan!.size.h) * 2];
    // Two lines through the point, both on the floor: x and z are where.
    const [a, b, e] = [0, 8, 12].map((k) => view[k] - cx * view[k + 3]);
    const [c, d, f] = [0, 8, 12].map((k) => view[k + 1] - cy * view[k + 3]);
    const by = a * d - b * c;
    return { x: (b * f - d * e) / by, z: (c * e - a * f) / by };
  };

  /**
   * Names fly on hairlines over their columns: above everything that stands
   * under the name, off every other name and line, as low as that allows.
   */
  const raise = () => {
    const [stand] = stands;
    const view = plan!.views[0];
    const { project } = cameraOf(stand.look, 0);
    const tops = models.map((_, i) => {
      const k = i * 3;
      if (!stand.size[k]) return { x: -1e6, y: 1e6, half: 0 };
      const p = project(stand.at[k], stand.size[k + 1], stand.at[k + 2]);
      return { ...p, half: (stand.look.zoom * p.near) / 2 };
    });
    const tall = px() * (1.2 + OVER) + 4;
    // Up to the words above the picture.
    const low = plan!.phone || plan!.size.h < 500;
    const ceiling = view.y - (low ? 40 : 28);
    // Where each name could hang: in the middle over its column or to a side,
    // as low as the columns under it allow.
    const spots = (i: number) => {
      const { x, y: top } = tops[i];
      const w = wide(models[i].name, px()) + (markOf(i) ? px() * 1.6 : 0);
      return [-0.5, -0.1, -0.9].flatMap((shift) => {
        const left = x + shift * w;
        const [from, to] = [left - 2, left + w + 2];
        if (from < 14 || to > plan!.size.w - 14) return [];
        const under = Math.min(
          ...tops.map((p) =>
            p.x + p.half > from && p.x - p.half < to ? p.y : Infinity,
          ),
        );
        const low = Math.max(16, top + 8 - under) + tall / 2;
        return [{ i, x, top, shift, from, to, low }];
      });
    };
    type Spot = ReturnType<typeof spots>[number] & { lift: number };
    const clear = (a: Spot, b: Spot) => {
      const [y, z] = [a.top - a.lift, b.top - b.lift];
      return (
        // The names stand apart,
        (a.from >= b.to + 14 ||
          a.to <= b.from - 14 ||
          Math.abs(y - z) >= tall) &&
        // and neither line runs through the other's name.
        (a.x + 1 <= b.from ||
          a.x - 1 >= b.to ||
          a.top <= z - tall / 2 ||
          y >= z) &&
        (b.x + 1 <= a.from ||
          b.x - 1 >= a.to ||
          b.top <= y - tall / 2 ||
          z >= y)
      );
    };
    /** Off the page's own words, with room between. */
    const free = ({ from, to, top, lift }: Spot) =>
      plan!.words.every(
        ({ x, y, w, h }) =>
          from >= x + w + 14 ||
          to <= x - 14 ||
          top - lift - tall / 2 >= y + h + 8 ||
          top - lift + tall / 2 <= y - 8,
      );
    /** Every name of the list in its place, the lines as short as can be. */
    const place = (list: number[]) => {
      let least = Infinity;
      let found: Spot[] = [];
      const next = (done: Spot[], length: number) => {
        if (length >= least) return;
        if (done.length === list.length) {
          [least, found] = [length, done];
          return;
        }
        for (const spot of all[done.length])
          for (
            let lift = spot.low;
            spot.top - lift - tall / 2 > ceiling;
            lift += 4
          ) {
            const here = { ...spot, lift };
            if (!free(here) || !done.every((one) => clear(one, here))) continue;
            next([...done, here], length + lift);
            break;
          }
      };
      const all = list.map(spots);
      next([], 0);
      return found.map(({ i, lift, shift }) => ({ i, lift, shift }));
    };
    // As many as find room together, the best first.
    const most = plan!.phone ? 3 : 5;
    let kept: number[] = [];
    flags = [];
    for (const i of leaders(test, most + 4)) {
      const all = place([...kept, i]);
      if (all.length <= kept.length) continue;
      [kept, flags] = [[...kept, i], all];
      if (kept.length === most) return;
    }
  };
  /** Its maker's drawing, where there is one. */
  const markOf = (i: number) => markUrl(models[i].maker);
  /** Names are a little larger where there is room for it. */
  const px = () => (plan!.phone ? 12 : 13);

  const pixels = pacer();
  const paint = (time: number) => {
    frame = 0;
    if (!plan || !stands.length) return;
    const still = prefersReducedMotion();
    const dt = Math.min(0.05, last ? (time - last) / 1000 : 0.016);
    last = time;
    if (pixels.frame(time))
      painter.resize(plan.size.w, plan.size.h, pixels.ratio(), pixels.fine());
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
    if (still) place = Math.round(target);
    else {
      // A spring that never swings past: a jerky wheel becomes one movement.
      const pull = 2 / FOLLOW;
      const [off, x] = [place - target, pull * dt];
      const fade = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const drive = (speed + pull * off) * dt;
      speed = (speed - pull * drive) * fade;
      place = target + (off + drive) * fade;
      if (Math.abs(place - target) < 0.0006 && Math.abs(speed) < 0.004)
        [place, speed] = [target, 0];
      else moving = true;
    }
    calls.onMove(place, target);
    const from = Math.min(stands.length - 1, Math.floor(place));
    const next = Math.min(stands.length - 1, from + 1);
    const t = next === from ? 0 : travel(place - from);
    const [a, b] = [stands[from], stands[next]];
    const weight = (i: number) =>
      (i === from ? 1 - t : 0) + (i === next && next !== from ? t : 0);
    const nearest = t < 0.5 ? from : next;

    // It sways while someone looks at it, and rests when they do not.
    const awake = still
      ? 0
      : 1 - smooth(clamp((time - stirred - SWAY_MS) / 2500));
    quiet = toward(quiet, awake, 2);
    const { w, h } = plan.size;
    lean.x = toward(lean.x, mouse && !still ? mouse.x / w - 0.5 : 0, 3);
    lean.y = toward(lean.y, mouse && !still ? mouse.y / h - 0.5 : 0, 3);
    warp = warping ? clamp(warp + dt / (WARP_MS / 1000)) : 0;
    if (warping && warp < 1) moving = true;
    const age = time - birth;
    // It comes to rest from a little further off, once.
    const settle = still ? 0 : 1 - outExpo(clamp(age / 2200));
    if (settle > 0.001) moving = true;
    const mid = (of: (look: Look) => number) => lerp(of(a.look), of(b.look), t);
    const look: Look = {
      yaw:
        mid((look) => look.yaw) +
        (Math.sin(time / 3600) * 1.6 + lean.x * 7) * quiet -
        settle * 9,
      pitch: Math.max(
        1.5,
        mid((look) => look.pitch) +
          (Math.cos(time / 4300) * 0.5 + lean.y * 4) * quiet +
          settle * 6,
      ),
      fov: mid((look) => look.fov),
      zoom:
        Math.exp(mid((look) => Math.log(look.zoom))) *
        Math.exp(2.4 * warp * warp) *
        (1 - settle * 0.12),
      centre: {
        x: mid((look) => look.centre.x),
        y: mid((look) => look.centre.y),
      },
      aim: [0, 1, 2].map((d) => mid((look) => look.aim[d])) as Ink,
    };
    camera = cameraOf(look, lerp(a.haze, b.haze, t));
    camera.seconds = still ? 0 : (time % 1e6) / 1000;
    // No plate of the company mark is darker than its light makes it.
    camera.edge = 0.9 * lerp(...([a, b].map((s) => s.form[0]) as Pair), t);
    const { project } = camera;

    // The light under the pointer, and the rings that run over the floor.
    if (mouse && !still) {
      const at = onFloor(mouse.x, mouse.y);
      const fresh = lamp.power < 0.02;
      if (Math.hypot(at.x, at.z) < ROOM.w * 2) {
        lamp.x = fresh ? at.x : toward(lamp.x, at.x, 9, 0.02);
        lamp.z = fresh ? at.z : toward(lamp.z, at.z, 9, 0.02);
      }
    }
    lamp.power = toward(lamp.power, mouse && !still ? 1 : 0, 4, 0.01);
    camera.floor = {
      y: 0,
      half: 0.5,
      power: 1 - warp,
      gloss: lerp(a.gloss, b.gloss, t),
      seams: lerp(a.seams, b.seams, t),
      spread: 13,
      lamp,
      waves: still
        ? []
        : [birth + 260, swapped].map((from) => ({
            x: along(0.75),
            z: 0,
            age: Math.max(0, time - from) / 1000,
          })),
    };

    // Every column, on its way.
    const building = !still && age < NAMES_AT + NAMES_MS;
    const swap = still ? 1 : clamp((time - swapped) / SWAP_MS);
    if (building || swap < 1) moving = true;
    if (swap >= 1) before = null;
    const { blocks, threads, walls } = scene;
    blocks.count = threads.count = walls.count = scene.large!.count = 0;
    const flying = a.form[0] !== b.form[0];
    for (let i = 0; i < n; i += 1) {
      const k = i * 3;
      // The one the third scene is about keeps step with the camera.
      const led = i === pair[1] && !flying;
      const own = still ? Math.round(t) : led ? t : ownTime(t, i);
      const share = led ? own : smooth(own);
      const old = before && from === 0 ? smooth(ownTime(swap, i)) : 1;
      const part = (of: (s: Stand) => Float32Array, d: number) => {
        const start =
          old < 1 ? lerp(of(before!)[k + d], of(a)[k + d], old) : of(a)[k + d];
        return lerp(start, of(b)[k + d], share);
      };
      const at = [0, 1, 2].map((d) => part((s) => s.at, d));
      const sides = [0, 1, 2].map((d) => part((s) => s.size, d));
      // One that has no place in a scene goes into the floor where it is,
      // and comes up where it is wanted.
      const [here, there] = [a.size[k] > 0, b.size[k] > 0];
      if (here !== there && !flying) {
        const stand = here ? a : b;
        for (const d of [0, 2]) {
          at[d] = stand.at[k + d];
          sides[d] = stand.size[k + d];
        }
        sides[1] = stand.size[k + 1] * smooth(here ? 1 - own : own);
        at[1] = sides[1] / 2;
      }
      if (building) {
        const own = clamp(
          (age - ((at[0] / ROOM.w + 0.5) * 0.8 + luck(i) * 0.2) * BUILD_MS) /
            RISE_MS,
        );
        sides[1] *= outExpo(own);
        at[1] = sides[1] / 2;
      }
      const form = formOn(own, a.form[i], b.form[i]);
      const round = clamp(form - 1);
      if (flying) {
        // In the air it is a point of light, on an arc of its own.
        at[1] += Math.sin(own * Math.PI) * (2 + luck(i + 900) * 9);
        for (const d of [0, 1, 2]) sides[d] = lerp(sides[d], 0.34, round);
      }
      now.at.set(at, k);
      now.size.set(sides, k);
      now.pick[i] = toward(now.pick[i], i === hover ? 1 : 0, 14);
      if (sides[0] < 0.02 || sides[1] < 0.02) continue;
      const pick = now.pick[i];
      const inkAt = (s: Stand) => [...s.ink.subarray(k, k + 3)] as Ink;
      const ink = mix(mix(inkAt(a), inkAt(b), share), CREAM, pick);
      if (flying) {
        // A spark leaves a little of its way behind it.
        const was = Math.max(0, own - 0.07);
        const from = [0, 1, 2].map(
          (d) =>
            lerp(a.at[k + d], b.at[k + d], smooth(was)) +
            (d === 1 ? Math.sin(was * Math.PI) * (2 + luck(i + 900) * 9) : 0),
        );
        line(
          "threads",
          at,
          from,
          ink,
          round * 0.8,
          sides[0] * look.zoom * 0.7,
          -1,
        );
      }
      const to =
        sides[0] * look.zoom > 44 && scene.large!.count < 8
          ? scene.large!
          : blocks;
      to.data.set(
        [
          ...at,
          ...sides,
          ...ink,
          Math.max(lerp(a.filled[i], b.filled[i], share), round),
          lerp(a.lit[i], b.lit[i], share),
          0,
          form,
          0,
        ],
        to.count * BLOCK,
      );
      to.count += 1;
    }

    /* What the floor says, and who stands on it. */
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
    const [one, two] = [weight(0), weight(1)];
    const word = (alpha: number) => smooth(clamp(alpha * 2 - 1));
    const front = ROOM.d / 2 + 1.4;
    const risen = still ? 1 : smooth(clamp((age - 500) / 700));
    if (one > 0.5) {
      for (const { text, at } of YEARS) {
        const p = project(along(at), 0, front);
        say(`year:${text}`, text, p, {
          y: p.y + 14,
          alpha: word(one) * risen,
        });
      }
      const [seam, end] = [along(SEAM), ROOM.w / 2];
      line(
        "walls",
        [seam, 0.02, front],
        [lerp(seam, end, risen), 0.02, front],
        EMBER,
        word(one),
        1.6,
      );
      const middle = project(
        lerp(seam, end, plan.phone ? 0.34 : 0.4),
        0,
        front,
      );
      say("new", "Last 60 days", middle, {
        y: middle.y + 14,
        tone: "title",
        alpha: word(one) * risen,
        rank: 2,
      });
    }
    if (two > 0.5) {
      for (const usd of PRICES) {
        const p = project(along(priceAt(usd)), 0, front);
        say(`usd:${usd}`, dollars(usd), p, { y: p.y + 14, alpha: word(two) });
      }
      line(
        "walls",
        [-ROOM.w / 2, 0.02, front],
        [ROOM.w / 2, 0.02, front],
        RULE,
        0.7 * word(two),
        1,
      );
      const under = project(0, 0, front);
      say("title:usd", "Price for a million tokens written", under, {
        y: under.y + 36,
        tone: "title",
        alpha: word(two),
      });
    }
    // The same score, at both ends of the prices.
    if (two > 0.4) {
      const [old, new_] = pair.map((i) => [
        now.at[i * 3],
        now.size[i * 3 + 1],
        now.at[i * 3 + 2],
      ]);
      const reach = word(two);
      line(
        "threads",
        new_,
        old.map((part, d) => lerp(new_[d], part, reach)),
        [1.35, 1.1, 0.9],
        reach,
        1.4,
      );
      for (const [k, i] of pair.entries()) {
        const p = project(...([old, new_][k] as Ink));
        say(`pair:${i}`, models[i].name, p, {
          mark: markOf(i),
          y: p.y - 40,
          // On a phone they stand close: each keeps to its own side.
          shift: plan.phone ? [-0.22, -0.78][k] : -0.5,
          over: dollars(models[i].price!),
          tone: "name",
          px: px(),
          alpha: word(two),
          rank: 1,
        });
      }
    }
    // Who leads, on hairlines.
    if (one > 0.4 && flags.length) {
      const up =
        word(one) *
        smooth(clamp((swap - 0.72) / 0.28)) *
        (still ? 1 : smooth(clamp((age - NAMES_AT) / NAMES_MS)));
      const tall = px() * (1.2 + OVER) + 4;
      for (const [rank, { i, lift, shift }] of flags.entries()) {
        const k = i * 3;
        const top = now.size[k + 1];
        const p = project(now.at[k], top, now.at[k + 2]);
        const pole = (lift - tall / 2 - 3) / (look.zoom * p.near);
        line(
          "threads",
          [now.at[k], top + 0.4, now.at[k + 2]],
          [now.at[k], top + pole, now.at[k + 2]],
          HOT,
          0.5 * up,
          1,
        );
        say(`lead:${i}`, models[i].name, p, {
          mark: markOf(i),
          y: p.y - lift,
          over: percent(models[i].scores[test]!),
          shift,
          tone: "name",
          px: px(),
          alpha: up * (hover >= 0 && hover !== i ? 0.35 : 1),
          firm: true,
          rank: 1 + rank / 10,
        });
      }
    }
    if (t > 0) moving = true;

    // The one under the pointer.
    const picking = calls.at();
    if (mouse && Math.abs(picking - Math.round(picking)) < 0.12)
      point(nearestTo(mouse.x, mouse.y, 14));
    else point(-1);
    if (hover >= 0 && !(nearest === 0 && flags.some(({ i }) => i === hover))) {
      const model = models[hover];
      const k = hover * 3;
      const p = project(now.at[k], now.size[k + 1], now.at[k + 2]);
      const score = model.scores[nearest === 0 ? test : 0];
      say(
        "pick",
        `${model.name}${nearest === 1 && model.price ? `, ${dollars(model.price)}` : ""}`,
        p,
        {
          mark: markOf(hover),
          y: p.y - 30,
          over: score === null ? "No score" : percent(score),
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
  /** The column nearest to a point of the picture. */
  const nearestTo = (x: number, y: number, room: number) => {
    const scene = Math.round(calls.at());
    if (!camera || scene === 2 || scene === 4) return -1;
    let [best, least] = [-1, room];
    for (let i = 0; i < n; i += 1) {
      const k = i * 3;
      if (now.size[k] < 0.02) continue;
      const [px, pz] = [now.at[k], now.at[k + 2]];
      const top = camera.project(px, now.size[k + 1], pz);
      const foot = camera.project(px, 0, pz);
      const far = Math.hypot(
        x - top.x,
        y - clamp(y, Math.min(top.y, foot.y), Math.max(top.y, foot.y)),
      );
      // Of two in one place the nearer to the reader wins, and the lit one.
      const off = far - top.near * 2 - (models[i].recent ? 3 : 0);
      if (far < room && off < least) [least, best] = [off, i];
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
      if (resized)
        painter.resize(next.size.w, next.size.h, pixels.ratio(), pixels.fine());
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
    /** For the tests: where a model's column stands on the screen. */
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
