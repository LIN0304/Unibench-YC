/*
 * The intro film: flat colour, big words, and three ideas. New models pile up;
 * one picture shows them all, and the winner changes with the test; one score
 * can cost four times another; and every number says who tested it.
 *
 * Every picture is worked out from its time alone, so any frame can be drawn
 * in any order (scripts/build-intro.mjs). The numbers and the names come from
 * the front page's data. Lengths are for a stage 960 by 540, or 540 by 960.
 */
import {
  TILES,
  clamp,
  dollars,
  lerp,
  luck,
  models,
  percent,
  smooth,
} from "../../src/front/blocks";
import { from, pair, tests } from "../../src/front/data.json";
import { hive } from "../../src/space/comb";
import { fall, type Box } from "./fall";
import {
  BLACK,
  CREAM,
  DEEP,
  type Dot,
  ORANGE,
  PEACH,
  type Pen,
  RUST,
  type Tones,
  hex,
  hexagon,
  inOut,
  letters,
  mix,
  out,
  part,
  plate,
  rounded,
  say,
  seen,
  set,
  solid,
  spring,
  trace,
} from "./pen";
import timeline from "./timeline.json";

const cut = timeline.cuts;
const FPS = 60;
const tall = innerHeight > innerWidth;
const [W, H] = tall ? [540, 960] : [960, 540];
/** One value for the wide film, one for the tall one. */
const pick = <T>(wide: T, high: T) => (tall ? high : wide);
const canvas = document.querySelector<HTMLCanvasElement>("#film")!;
canvas.width = W * 2;
canvas.height = H * 2;
const pen: Pen = canvas.getContext("2d", {
  alpha: false,
  willReadFrequently: true,
})!;
await document.fonts.load("640 40px Inter");

/** What the sound follows. */
const cues = {
  hits: [] as { at: number; x: number; hard: number }[],
  locks: [] as number[],
  ticks: [] as number[],
  taps: [] as number[],
  pops: [] as number[],
  coins: [] as number[],
};
/** Out in the sixty days before the lists were read, whatever day it is now. */
const fresh = models.filter((model) => model.day >= from);
const ground = (ink: string) => plate(pen, 0, 0, W, H, 0, ink);
const inside = (shape: () => void, paint: () => void) => {
  pen.save();
  shape();
  pen.clip();
  paint();
  pen.restore();
};
/** The camera moves in, slowly, on what is being said. */
function lean(t: number, from: number, to: number, x: number, y: number) {
  const z = 1 + 0.035 * part(t, from, to - from);
  pen.translate(x, y);
  pen.scale(z, z);
  pen.translate(-x, -y);
}
/** Several lines, one after the other. */
function lines(
  t: number,
  text: string[],
  at: number,
  until: number,
  {
    x,
    y,
    size,
    ink = BLACK,
    lead = 0.98,
    gap = 0.1,
  }: {
    x: number;
    y: number;
    size: number;
    ink?: string;
    lead?: number;
    gap?: number;
  },
) {
  text.forEach((line, i) =>
    say(pen, t, line, {
      ...{ x, y: y + i * size * lead, size, ink },
      ...{ at: at + i * gap, until: until + i * 0.03 },
    }),
  );
}
function pointer(x: number, y: number, press: number, turn = 0) {
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.scale(2.1 - 0.35 * press, 2.1 - 0.35 * press);
  trace(pen, [
    [0, 0],
    [0, 17.2],
    [4.1, 13.4],
    [6.9, 19.7],
    [10, 18.3],
    [7.2, 12.2],
    [12.6, 11.8],
  ]);
  pen.lineJoin = "round";
  pen.lineWidth = 3;
  pen.strokeStyle = CREAM;
  pen.stroke();
  pen.fillStyle = BLACK;
  pen.fill();
  pen.restore();
}

/* ---- 1. The question, and what falls on it ---------------------------------- */
const ASK = pick(
  ["Which AI", "should you use?"],
  ["Which AI", "should", "you use?"],
);
const asked = { x: pick(56, 34), y: pick(236, 330), size: pick(116, 116) };
const things: (Box & {
  text: string;
  ink: string;
  on: string;
  size: number;
  dx: number;
  dy: number;
  soft: number;
})[] = [];
ASK.forEach((line, row) => {
  const type = { size: asked.size };
  const { x: places } = letters(pen, line, type);
  [...line].forEach((text, i) => {
    if (text === " ") return;
    set(pen, type);
    const m = pen.measureText(text);
    const [l, r] = [-m.actualBoundingBoxLeft, m.actualBoundingBoxRight];
    const [up, down] = [m.actualBoundingBoxAscent, m.actualBoundingBoxDescent];
    const [hw, hh] = [Math.max(4, (r - l) / 2 - 1), (up + down) / 2 - 1];
    const [dx, dy] = [(l + r) / 2, (down - up) / 2];
    things.push({
      ...{ text, ink: BLACK, on: "", size: asked.size, dx, dy, soft: 0 },
      ...{
        x: asked.x + places[i] + dx,
        y: asked.y + row * asked.size * 0.98 + dy,
      },
      ...{ a: 0, hw, hh, hangs: true, lets: 2.7 + 0.5 * luck(row * 20 + i) },
    });
  });
});
const LETTERS = things.length;
// The newest first. Together they cover most of the picture.
{
  const names = [...fresh]
    .sort((a, b) => b.day - a.day)
    .map(({ name }) => name);
  const looks = [
    [ORANGE, BLACK],
    [BLACK, CREAM],
    [PEACH, BLACK],
    [ORANGE, BLACK],
    [BLACK, CREAM],
    [RUST, CREAM],
  ];
  const size = (name: string, i: number) =>
    (name.length > 18 ? 0.62 : name.length > 13 ? 0.86 : 1.12) *
    (0.88 + 0.3 * luck(i + 3));
  const type = (s: number) => ({ size: s, weight: 600, tight: -0.03 });
  const area = names.reduce((sum, name, i) => {
    const s = size(name, i) * 30;
    return sum + (letters(pen, name, type(s)).wide + s * 1.3) * s * 1.75;
  }, 0);
  const scale = 30 * Math.sqrt((W * H * pick(0.66, 0.62)) / area);
  names.forEach((text, i) => {
    const s = size(text, i) * scale;
    const [hw, hh] = [
      letters(pen, text, type(s)).wide / 2 + s * 0.65,
      s * 0.875,
    ];
    const [on, ink] = looks[i % looks.length];
    const u = i / (names.length - 1);
    const room = W - 2 * hw - 16;
    things.push({
      ...{ text, ink, on, size: s, dx: 0, dy: 0 },
      soft: i % 3 === 1 ? hh : s * 0.38,
      x: 8 + hw + room * ((0.62 + i * 0.618) % 1),
      y: -70 - 30 * luck(i),
      a: (luck(i + 50) - 0.5) * 0.9,
      ...{ hw, hh, vy: 420, va: (luck(i + 90) - 0.5) * 3 },
      at: cut.fall - 0.25 + 2.35 * u ** 0.66,
    });
  });
}
const pile = fall(things, { left: 0, right: W, floor: H }, cut.count + 0.6);
cues.hits = pile.hits.filter(({ at }) => at < cut.count + 0.1);
function sceneAsk(t: number) {
  ground(CREAM);
  if (t < cut.fall - 0.25) {
    // The first picture already asks.
    lines(t, ASK, -0.12, Infinity, { ...asked, gap: 0.16 });
    return;
  }
  things.forEach((thing, i) => {
    if (t < (thing.at ?? 0)) return;
    const { x, y, a } = pile.at(i, t);
    pen.save();
    pen.translate(x, y);
    pen.rotate(a);
    if (i < LETTERS) {
      set(pen, { size: thing.size });
      pen.fillStyle = thing.ink;
      pen.fillText(thing.text, -thing.dx, -thing.dy);
    } else {
      const { hw, hh, size, soft } = thing;
      plate(pen, -hw, -hh, hw * 2, hh * 2, soft, thing.on);
      set(pen, { size, weight: 600, tight: -0.03 });
      pen.fillStyle = thing.ink;
      pen.fillText(thing.text, -hw + size * 0.65, size * 0.35);
    }
    pen.restore();
  });
}

/* ---- 2. How many ------------------------------------------------------------ */
const COUNT = pick(
  ["23 new models", "in 60 days."],
  ["23 new", "models", "in 60", "days."],
).map((line) => line.replace("23", String(fresh.length)));
cues.pops.push(cut.count);
function sceneCount(t: number) {
  ground(ORANGE);
  const s = t - cut.count;
  lean(t, cut.count, cut.name + 0.3, 0, H / 2);
  // Two cells of the comb, far too big for the picture, turning.
  const slide = out(part(s, 0.1, 1.4));
  hex(
    pen,
    pick(905, 470) + 160 * (1 - slide),
    pick(70, 120) - 40 * (1 - slide),
    210,
    mix(ORANGE, PEACH, 0.62),
    s * 0.16,
  );
  hex(
    pen,
    pick(905, 470) + 160 * (1 - slide),
    pick(70, 120) - 40 * (1 - slide),
    104,
    ORANGE,
    s * 0.16,
  );
  hex(
    pen,
    pick(838, 420) + 90 * (1 - slide),
    pick(560, 930) + 160 * (1 - slide),
    168,
    mix(ORANGE, RUST, 0.75),
    -s * 0.12 + 0.2,
  );
  const [x, y, size] = pick([56, 262, 114], [34, 420, 118]);
  const up = Math.round(fresh.length * out(part(s, 0.12, 0.8)));
  COUNT.forEach((line, i) => {
    const text = i
      ? line
      : line.replace(String(fresh.length), String(up).padStart(2, "0"));
    say(pen, t, text, {
      ...{ x, y: y + i * size * 0.96, size, ink: BLACK },
      at: cut.count + 0.12 + i * 0.13,
    });
  });
}
for (let i = 1; i <= 12; i += 1)
  cues.ticks.push(cut.count + 0.12 + 0.6 * (i / 12) ** 2);

/* ---- 3. The name ------------------------------------------------------------- */
/** The company's icon: seven squares, four units wide, five apart. */
interface Mark {
  x: number;
  y: number;
  unit: number;
}
const tiles = TILES.map(([x, y]) => ({ x: x * 5, y: y * 5 }));
function mark({ x, y, unit }: Mark, t: number, at: number, step: number) {
  tiles.forEach((tile, i) => {
    const s = t - at - i * step;
    if (s <= 0) return;
    const k = spring(s, 15, 14);
    const w = 4 * unit * k;
    const [cx, cy] = [x + (tile.x + 2) * unit, y + (tile.y + 2) * unit];
    plate(
      pen,
      cx - w / 2,
      cy - w / 2,
      w,
      w,
      0,
      i === tiles.length - 1 ? CREAM : ORANGE,
    );
  });
}
const NAME = { size: pick(136, 112) };
const nameWide = letters(pen, "UniBench", NAME).wide;
const home: Mark & { nx: number; ny: number } = tall
  ? { unit: 15, x: 270 - 105, y: 240, nx: 270 - nameWide / 2, ny: 568 }
  : (() => {
      const unit = 9.6;
      const x = (W - (14 * unit + 38 + nameWide)) / 2;
      return {
        unit,
        x,
        y: 150,
        nx: x + 14 * unit + 38,
        ny: 150 + 7 * unit + NAME.size * 0.36,
      };
    })();
const CLAIM = pick(
  ["AI test scores, all in one place."],
  ["AI test scores,", "all in one place."],
);
/** On the wide film the line is as wide as the icon and the name above it. */
const CLAIM_SIZE = tall
  ? 52
  : (100 * (home.nx + nameWide - home.x)) /
    letters(pen, CLAIM[0], { size: 100, weight: 500, tight: -0.035 }).wide;
const LOCK = cut.lock;
const TILE_STEP = (cut.named - LOCK - 0.15) / 5;
tiles.forEach((_, i) =>
  cues.locks.push(LOCK + Math.max(0, i - 1) * TILE_STEP + 0.05),
);
function sceneName(t: number) {
  ground(BLACK);
  const s = t - cut.name;
  // Wide, the icon stands in the middle until the name needs the room.
  const aside = pick(inOut(part(t, cut.named - 0.14, 0.36)), 1);
  const at: Mark = {
    unit: lerp(home.unit * 1.45, home.unit, aside),
    x: 0,
    y: 0,
  };
  at.x = lerp(W / 2 - 7 * at.unit, home.x, aside);
  at.y = lerp(H / 2 - 7 * at.unit, home.y, aside);
  // Everything so far shrinks into the first tile.
  const k = inOut(part(s, 0, LOCK - cut.name));
  if (k < 1) {
    const side = 4 * at.unit;
    const [w, h] = [lerp(W, side, k), lerp(H, side, k)];
    const [x, y] = [lerp(0, at.x, k), lerp(0, at.y, k)];
    inside(
      () => {
        pen.beginPath();
        pen.rect(x, y, w, h);
      },
      () => {
        pen.translate(x + w / 2, y + h / 2);
        const z = Math.max(w / W, h / H);
        pen.scale(z, z);
        pen.translate(-W / 2, -H / 2);
        sceneCount(t);
        pen.globalAlpha = smooth(part(k, 0.55, 0.4));
        ground(ORANGE);
        pen.globalAlpha = 1;
      },
    );
  } else {
    const [first, ...rest] = tiles;
    plate(
      pen,
      at.x + first.x * at.unit,
      at.y + first.y * at.unit,
      4 * at.unit,
      4 * at.unit,
      0,
      ORANGE,
    );
    rest.forEach((tile, i) => {
      const r = t - LOCK - i * TILE_STEP;
      if (r <= 0) return;
      // Each comes in from its own side, and stops dead against its place.
      const far = (1 - out(clamp(r / 0.34))) * 62;
      const w = 4 * at.unit;
      const [ox, oy] = [Math.sign(tile.x - 4), Math.sign(tile.y - 6)];
      plate(
        pen,
        at.x + tile.x * at.unit + ox * far * at.unit * 0.5,
        at.y + tile.y * at.unit + (ox ? 0 : oy) * far * at.unit * 0.5,
        w,
        w,
        0,
        i === rest.length - 1 ? CREAM : ORANGE,
      );
    });
  }
  say(pen, t, "UniBench", {
    x: home.nx,
    y: home.ny,
    ink: CREAM,
    at: cut.named + 0.04,
    step: 0.03,
    ...NAME,
  });
  CLAIM.forEach((line, i) =>
    say(pen, t, line, {
      size: CLAIM_SIZE,
      weight: 500,
      tight: -0.035,
      ink: pick("#d8c6b4", "#d8c6b4"),
      align: pick("left", "center"),
      x: pick(home.x + 1, 270),
      y: pick(394, 662) + i * 58,
      at: cut.named + 0.3 + i * 0.1,
      step: 0.01,
    }),
  );
}
/** Into the light tile, until it is the ground. */
function dive(t: number) {
  const k = part(t, cut.blocks - 0.42, 0.42);
  const [cx, cy] = [home.x + 12 * home.unit, home.y + 2 * home.unit];
  const z = Math.exp(
    Math.log((2.4 * Math.max(W, H)) / (4 * home.unit)) * k ** 2.6,
  );
  const go = smooth(part(k, 0.35, 0.65));
  pen.translate(lerp(cx, W / 2, go), lerp(cy, H / 2, go));
  pen.scale(z, z);
  pen.translate(-cx, -cy);
  sceneName(t);
  // The black must reach past the edge of the picture.
}

/* ---- 4. All of them, on one floor --------------------------------------------- */
const WHITE = "#fffdf9";
const tones = (lit: number): Tones => ({
  top: mix(PEACH, "#3a2c21", lit),
  left: mix(ORANGE, "#1d1612", lit),
  right: mix("#d95f0c", BLACK, lit),
});
const HIGH = pick(8.6, 9);
const FACTS = tests.findIndex(({ label }) => label === "Facts");
const SCIENCE = tests.findIndex(({ label }) => label === "Science");
const best = (test: number) =>
  Math.max(...fresh.map((m) => m.scores[test] ?? 0));
const leader = (test: number) =>
  fresh.find((model) => model.scores[test] === best(test))!;
const YAW = -24;
const stand = (() => {
  const from = seen({ yaw: YAW, pitch: 34, zoom: 1, x: 0, y: 0 });
  // The low ones in front, so that nothing hides behind a tall one.
  const cells = hive(fresh.length, 1).sort(
    (a, b) => from.near(a.u, a.v) - from.near(b.u, b.v),
  );
  return [...fresh]
    .sort((a, b) => (b.scores[FACTS] ?? -1) - (a.scores[FACTS] ?? -1))
    .map((model, i) => ({ model, x: cells[i].u, d: cells[i].v }));
})();
const KEYS = [
  { text: "Maths", test: 0 },
  { text: "Coding", test: 1 },
  { text: "Facts", test: FACTS },
  { text: "Science", test: SCIENCE },
];
const PRESS = 15.5;
cues.taps.push(PRESS);
stand.forEach(
  (_, i) => i % 3 === 0 && cues.ticks.push(cut.blocks + 0.02 + i * 0.011),
);
cues.pops.push(cut.taller + 0.95, PRESS + 0.75, PRESS + 1);
/** Names that hop over the floor while it is still flat. */
const HOP = 0.25;
const HOPS = [
  "GLM-5.4",
  "GPT-6.3 Astra",
  "Muse Ember 1.1",
  "Claude Opus 5.6",
  "Gemini Helium",
].map((name, i) => ({ name, at: cut.blocks + 0.75 + i * HOP }));
cues.pops.push(...HOPS.map(({ at }) => at));
function tag(
  text: string,
  x: number,
  y: number,
  s: number,
  side: number,
  long = 30,
) {
  if (s <= 0) return;
  const k = spring(s, 13, 13);
  const size = pick(20.5, 23);
  const type = { size, weight: 600, tight: -0.03 };
  const [w, h] = [letters(pen, text, type).wide + size * 1.3, size * 1.85];
  const left = clamp(x - w * (0.5 - side * 0.32), 12, W - w - 12);
  pen.fillStyle = BLACK;
  pen.fillRect(x - 1.5, y - long * k, 3, long * k);
  pen.save();
  pen.translate(x, y - long);
  pen.scale(k, k);
  pen.translate(-x, -(y - long));
  plate(pen, left, y - long - h + 1, w, h, size * 0.42, BLACK);
  set(pen, type);
  pen.fillStyle = CREAM;
  pen.fillText(text, left + size * 0.65, y - long - h / 2 + size * 0.36);
  pen.restore();
}
function sceneBlocks(t: number) {
  ground(CREAM);
  const drift = (t - cut.blocks) * 1.7;
  // The floor goes a little to the side when the keys come.
  const aside = inOut(part(t, cut.pick - 0.05, 0.6));
  const push = 1 + 0.05 * smooth(part(t, cut.blocks, 8));
  const eye = seen({
    ...{ yaw: YAW - 3 + drift, pitch: 34 },
    zoom: pick(28.5, 27.5) * push,
    x: pick(738, 270),
    y: pick(404, lerp(640, 648, aside)),
  });
  const change = (i: number) => out(part(t, PRESS + 0.08 + i * 0.008, 0.75));
  const grow = (i: number) => spring(t - cut.taller - 0.05 - i * 0.012, 7, 8);
  const places = stand.map(({ model, x, d }, i) => {
    const first = model.scores[FACTS];
    const next = model.scores[SCIENCE];
    const k = change(i);
    const score = lerp(first ?? 0, next ?? 0, k);
    const now = k > 0.5 ? next : first;
    const lit = lerp(
      Number(first === best(FACTS)) * smooth(part(t, cut.taller + 0.6, 0.35)),
      Number(next === best(SCIENCE)),
      k,
    );
    const hop = HOPS.find(({ name }) => name === model.name);
    const lift = hop ? Math.sin(Math.PI * part(t, hop.at - 0.03, 0.42)) : 0;
    const high = 0.3 + 1.1 * lift + (HIGH * score * grow(i)) / 100;
    return {
      model,
      x,
      d,
      high,
      lit,
      hollow: now === null && t > cut.taller,
      i,
    };
  });
  const land = (i: number) => spring(t - cut.blocks + 0.06 - i * 0.011, 9, 10);
  places
    .sort((a, b) => eye.near(a.x, a.d) - eye.near(b.x, b.d))
    .forEach(({ x, d, high, lit, hollow, i }) => {
      const k = land(i);
      if (k <= 0) return;
      const floor = hexagon(x, d, 1.06 * Math.min(1.04, k));
      if (hollow && high < 0.35) {
        trace(
          pen,
          floor.map(([a, b]) => eye.at(a, 0, b)),
        );
        pen.strokeStyle = mix(PEACH, ORANGE, 0.5);
        pen.lineWidth = 1.6;
        pen.stroke();
        return;
      }
      const drop = (1 - Math.min(1, k)) * 7;
      solid(pen, eye, floor, drop, drop + high, tones(lit));
    });
  const top = (name: string) => {
    const it = places.find(({ model }) => model.name === name)!;
    return eye.at(it.x, it.high, it.d);
  };
  // One block after the other says which model it is.
  HOPS.forEach(({ at, name }) => {
    const until = at + HOP - 0.02;
    if (t < at || t >= until) return;
    tag(name, ...top(name), (t - at) * 1.5, 0);
  });
  const gone = t > PRESS + 0.1;
  if (!gone)
    tag(
      `${leader(FACTS).name}  ${percent(leader(FACTS).scores[FACTS]!)}`,
      ...top(leader(FACTS).name),
      t - cut.taller - 0.9,
      pick(0, 0.2),
    );
  stand
    .filter(({ model }) => model.scores[SCIENCE] === best(SCIENCE))
    .sort((a, b) => top(a.model.name)[0] - top(b.model.name)[0])
    .forEach(({ model }, i) =>
      tag(
        `${model.name}  ${percent(model.scores[SCIENCE]!)}`,
        ...top(model.name),
        t - PRESS - 0.7 - i * 0.25,
        i ? 0.6 : -0.6,
        i ? 26 : pick(54, 104),
      ),
    );

  const at = pick({ x: 48, y: 116, size: 77 }, { x: 34, y: 108, size: 84 });
  lines(
    t,
    pick(
      ["Every block", "is an AI model."],
      ["Every block", "is an AI", "model."],
    ),
    cut.blocks + 0.08,
    cut.taller - 0.12,
    at,
  );
  lines(t, ["Taller", "is better."], cut.taller + 0.05, cut.pick - 0.12, at);
  lines(t, ["New test."], cut.pick + 0.05, Infinity, at);
  lines(t, ["New winner."], PRESS + 0.45, Infinity, {
    ...at,
    y: at.y + at.size * 0.98,
  });

  // The keys: one for each test.
  const come = (i: number) => spring(t - cut.pick - 0.1 - i * 0.07, 9, 9);
  const board = seen(
    pick(
      { yaw: YAW, pitch: 46, zoom: 41, x: 42, y: 412 },
      { yaw: -14, pitch: 48, zoom: 36, x: 30, y: 868 },
    ),
  );
  const [kw, kd] = [3.15, 2.3];
  let target: Dot = [0, 0];
  KEYS.map((key, i) => ({
    ...key,
    i,
    x: pick((i % 2) * (kw + 0.28), i * (kw + 0.22)),
    d: pick(Math.floor(i / 2) * (kd + 0.28), 0),
  }))
    .sort((a, b) => board.near(a.x, a.d) - board.near(b.x, b.d))
    .forEach(({ text, test, i, x, d }) => {
      const k = come(i);
      if (k <= 0) return;
      const chosen =
        test === FACTS
          ? 1 - part(t, PRESS, 0.08)
          : test === SCIENCE
            ? part(t, PRESS, 0.08)
            : 0;
      // The chosen key stays down, as on a till.
      const down = chosen;
      const press =
        test === SCIENCE
          ? part(t, PRESS - 0.07, 0.07) *
            (1 - 0.35 * out(part(t, PRESS + 0.05, 0.3)))
          : 0;
      const high = 0.95 - 0.5 * Math.max(down * 0.65, press);
      const low = -9 * (1 - k);
      solid(pen, board, rounded(x, d, kw, kd, 0.42), low, low + high, {
        top: mix(WHITE, ORANGE, chosen),
        left: mix(PEACH, "#dc5f0c", chosen),
        right: mix(mix(PEACH, ORANGE, 0.55), RUST, chosen),
      });
      pen.save();
      board.lay(pen, x + 0.3, low + high, d + kd - 0.5);
      set(pen, { size: 0.7, weight: 640, tight: -0.04 });
      pen.fillStyle = BLACK;
      pen.fillText(text, 0, 0);
      pen.restore();
      if (test === SCIENCE)
        target = board.at(x + kw * 0.8, low + high, d + kd * 0.66);
    });
  const near = out(part(t, PRESS - 0.95, 0.75));
  const leave = inOut(part(t, PRESS + 0.55, 0.6));
  if (near > 0 && leave < 1)
    pointer(
      target[0] + (1 - near) * pick(260, 120) + leave * 90,
      target[1] + (1 - near) * 240 + leave * 260,
      part(t, PRESS - 0.1, 0.08) * (1 - part(t, PRESS + 0.06, 0.12)),
    );
}

/* ---- 5. One score, two prices --------------------------------------------------- */
const [dear, cheap] = [models[pair.old], models[pair.now]];
const times = Math.round(dear.price! / cheap.price!);
const SHUT = 0.42;
const SLAP = 19;
const MORPH = cut.price;
/** One cell of the comb is what the cheap one costs; the dear one is so many. */
const COUNT_UP = [MORPH + 0.75, 1.1] as const;
/** When the one line about it comes. */
const LINE_TIMES = 22.5;
const CELLS = (() => {
  // A few cells stand large, in one row; many fill a small comb.
  const few = times <= 5;
  const r = few ? pick(52, 44) : pick(27, 25.5);
  const [x, y] = few ? pick([470, 137], [78, 316]) : pick([446, 98], [58, 272]);
  const wide = r * Math.sqrt(3);
  return Array.from({ length: times }, (_, i) => {
    const row = Math.floor(i / 10);
    return {
      r,
      x: x + ((i % 10) + (row % 2) / 2) * wide,
      y: y + row * 1.5 * r,
      at: COUNT_UP[0] + COUNT_UP[1] * ((i + 1) / times) ** 0.72,
    };
  });
})();
CELLS.forEach(({ at }) => cues.coins.push(at));
const ONE = { ...CELLS[0], y: pick(318, 588) };
cues.taps.push(SLAP + 0.07);
cues.pops.push(MORPH + 0.42);
const MUTED = "#c9b39d";
const small = { size: pick(23, 24), weight: 560, tight: -0.025 };
function sticker(
  text: string,
  x: number,
  y: number,
  size: number,
  turn: number,
  k: number,
) {
  if (k <= 0) return;
  const type = { size };
  const { wide } = letters(pen, text, type);
  const [w, h] = [wide + size * 0.72, size * 1.42];
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.scale(k, k);
  plate(pen, -w / 2, -h / 2, w, h, size * 0.26, CREAM);
  set(pen, type);
  pen.fillStyle = BLACK;
  pen.fillText(text, -wide / 2, size * 0.355);
  pen.restore();
}
function scenePair(t: number) {
  const shut = out(part(t, cut.pair, SHUT));
  const away = pick(W / 2, H / 2) * (1 - shut);
  const HARD = `${tests[0].label} test`;
  const [px, foot] = [pick(42, 34), pick(338, 350)];
  const half = (
    model: typeof dear,
    y: number,
    ink: string,
    soft: string,
    late: number,
  ) => {
    const at = cut.pair + late;
    const until = MORPH - 0.08;
    say(pen, t, model.name, {
      x: px + 3,
      y: y + pick(82, 96),
      size: 44,
      ink,
      at: at + 0.1,
      until,
      step: 0.012,
    });
    say(pen, t, HARD, {
      x: px + 4,
      y: y + pick(118, 134),
      ink: soft,
      at: at + 0.2,
      until,
      step: 0.01,
      ...small,
    });
    say(pen, t, percent(model.scores[0]!), {
      x: px - 6,
      y: y + foot,
      size: pick(204, 224),
      ink,
      at: at + 0.28,
      until,
      step: 0.05,
    });
  };
  // Two doors, one for each model.
  pen.save();
  pen.translate(...pick<Dot>([-away, 0], [0, -away]));
  plate(pen, 0, 0, pick(W / 2, W), pick(H, H / 2), 0, BLACK);
  if (t < MORPH + 0.4) half(dear, 0, CREAM, MUTED, 0);
  pen.restore();
  const k = inOut(part(t, MORPH, 0.5));
  if (k > 0) plate(pen, pick(W / 2, 0), pick(0, H / 2), W, H, 0, BLACK);
  // The orange one becomes a single cell: its price.
  const [x0, y0, w0, h0] = pick([W / 2, 0, W / 2, H], [0, H / 2, W, H / 2]);
  const door = () => {
    plate(pen, x0, y0, w0, h0, 0, ORANGE);
    pen.save();
    pen.translate(x0, 0);
    half(cheap, pick(0, H / 2 + 56), BLACK, "#4a1f04", 0.06);
    pen.restore();
  };
  if (k < 1) {
    const r = Math.exp(
      lerp(Math.log(Math.hypot(w0, h0) * 0.62), Math.log(ONE.r * 0.93), k),
    );
    pen.save();
    pen.translate(...pick<Dot>([away, 0], [0, away]));
    if (k > 0)
      inside(
        () =>
          trace(
            pen,
            hexagon(
              lerp(x0 + w0 / 2, ONE.x, k),
              lerp(y0 + h0 / 2, ONE.y, k),
              r,
            ),
            r * 0.14,
          ),
        k > 0.45 ? () => ground(ORANGE) : door,
      );
    else door();
    pen.restore();
  }
  if (t > MORPH + 0.2) {
    const bump =
      1 + 0.5 * Math.exp(-(t - MORPH - 0.5) * 12) * Number(t > MORPH + 0.5);
    if (k >= 1) hex(pen, ONE.x, ONE.y, ONE.r * 0.93 * bump, ORANGE, 0, 0.14);
    const name = { size: pick(34, 36), step: 0.012 };
    say(pen, t, dear.name, {
      x: px + 3,
      y: pick(66, 76),
      ink: CREAM,
      at: MORPH + 0.45,
      ...name,
    });
    say(pen, t, cheap.name, {
      x: px + 3,
      y: pick(270, 442),
      ink: ORANGE,
      at: MORPH + 0.3,
      ...name,
    });
    say(pen, t, dollars(cheap.price!), {
      x: px - 2,
      y: pick(348, 538),
      size: pick(88, 112),
      ink: ORANGE,
      at: MORPH + 0.38,
      step: 0.03,
    });
    say(pen, t, "for a million tokens written", {
      x: ONE.x + ONE.r * 1.5,
      y: ONE.y + 8,
      ink: MUTED,
      at: MORPH + 0.55,
      step: 0.005,
      ...small,
    });
    // Cell after cell, up to the other price.
    const there = CELLS.filter(({ at }) => t >= at).length;
    CELLS.forEach(({ x, y, r, at }) =>
      hex(pen, x, y, r * 0.93 * spring(t - at, 16, 16), CREAM, 0, 0.14),
    );
    if (there) {
      // The number climbs in whole dollars once there is one.
      const sum = there * cheap.price!;
      set(pen, { size: pick(142, 164) });
      pen.fillStyle = CREAM;
      pen.fillText(
        dollars(sum < 1 ? sum : Math.floor(sum)),
        px - 6,
        pick(188, 220),
      );
    }
    lines(
      t,
      pick([`${times}× the price.`], [`${times}×`, "the price."]),
      LINE_TIMES,
      Infinity,
      {
        ...pick({ x: 38, y: 490, size: 124 }, { x: 30, y: 728, size: 116 }),
        ink: CREAM,
        gap: 0.16,
      },
    );
  }
  // The sticker lands on the seam, and later waits in the corner.
  const s = t - SLAP;
  const land = s <= 0 ? 0 : 1 + 0.9 * Math.exp(-s * 16) * Math.cos(s * 17);
  const go = inOut(part(t, MORPH, 0.6));
  const at = pick([480, 440, 96], [270, 482, 80]);
  const to = pick([368, 54, 29], [418, 66, 34]);
  sticker(
    "Same score.",
    lerp(at[0], to[0], go),
    lerp(at[1], to[1], go),
    lerp(at[2], to[2], go),
    lerp(-0.07, 0.05, go),
    land,
  );
}
function shut(t: number) {
  sceneBlocks(t);
  scenePair(t);
}

/* ---- 6. The one line ------------------------------------------------------------- */
const LINE = { size: pick(128, 126), x: pick(44, 32), y: pick(250, 420) };
const DONT = pick(["Don’t trust us."], ["Don’t", "trust us."]);
const CHECK = 25;
const stop = (() => {
  const y = LINE.y + DONT.length * LINE.size * 0.98;
  const { wide } = letters(pen, "Check", LINE);
  return { y, x: LINE.x + wide + LINE.size * 0.18, r: LINE.size * 0.115 };
})();
cues.pops.push(CHECK + 0.3);
function sceneTrust(t: number) {
  ground(BLACK);
  lean(t, cut.trust, cut.check, stop.x, stop.y);
  lines(t, DONT, cut.trust + 0.04, Infinity, {
    ...LINE,
    ink: CREAM,
    gap: 0.12,
  });
  say(pen, t, "Check", {
    ...LINE,
    y: stop.y,
    ink: ORANGE,
    at: CHECK,
    step: 0.03,
  });
  hex(
    pen,
    stop.x,
    stop.y - stop.r * 0.92,
    stop.r * spring(t - CHECK - 0.24, 13, 14),
    ORANGE,
    0,
    0.1,
  );
}

/* ---- 7. Who tested it -------------------------------------------------------------- */
const TAP = 27.25;
/** Three cards: the best at facts, one of the best at science, the cheap one. */
const CARDS = [
  { model: leader(FACTS), test: FACTS, at: cut.check + 0.35 },
  { model: leader(SCIENCE), test: SCIENCE, at: 28.25 },
  { model: cheap, test: 0, at: 28.75 },
];
cues.taps.push(TAP);
cues.pops.push(TAP + 0.12, CARDS[1].at + 0.05, CARDS[2].at + 0.05);
function sceneCheck(t: number) {
  ground(ORANGE);
  const s = t - cut.check;
  hex(
    pen,
    pick(880, 500),
    pick(60, 900),
    250,
    mix(ORANGE, PEACH, 0.5),
    0.3 + s * 0.05,
  );
  lines(
    t,
    pick(
      ["Every score", "says who", "tested it."],
      ["Every score", "says who", "tested it."],
    ),
    cut.check + 0.3,
    Infinity,
    pick({ x: 48, y: 204, size: 80 }, { x: 34, y: 146, size: 88 }),
  );
  const [w, tallest] = [pick(380, 456), pick(352, 400)];
  const x = pick(W - w - 46, (W - w) / 2);
  const y = pick(H / 2 - tallest / 2, 404);
  const press = part(t, TAP - 0.09, 0.09) * (1 - out(part(t, TAP + 0.03, 0.3)));
  CARDS.forEach(({ model, test, at }, i) => {
    const k = spring(t - at, 9, 9);
    if (k <= 0) return;
    // The first one opens when it is tapped; the others come open.
    const open = i ? 1 : spring(t - TAP - 0.06, 10, 10);
    const h = lerp(tallest - 104, tallest, open);
    pen.save();
    pen.translate(
      x + w / 2 + (i ? (1 - k) * 620 : 0),
      y + h / 2 + (i ? 0 : (1 - k) * 640),
    );
    pen.rotate(i ? (1 - k) * 0.5 : 0);
    // What lies under it shows at the corners.
    pen.save();
    pen.rotate([0.06, -0.05, 0.04][i] * k);
    plate(pen, -w / 2, -h / 2, w, h, 30, [RUST, PEACH, RUST][i]);
    pen.restore();
    pen.translate(-w / 2, -h / 2);
    card(t, model, test, w, h, i ? 0 : press, open, i ? at + 0.1 : TAP + 0.2);
    pen.restore();
  });
  const near = out(part(t, TAP - 0.8, 0.65));
  const leave = inOut(part(t, TAP + 0.35, 0.6));
  if (near > 0 && leave < 1)
    pointer(
      x + pick(306, 356) + (1 - near) * 180 + leave * 200,
      y + pick(196, 226) + (1 - near) * 300 + leave * 360,
      press,
    );
}
/** A score, and below it who tested it: name and address. */
function card(
  t: number,
  model: typeof dear,
  test: number,
  w: number,
  h: number,
  press: number,
  open: number,
  typed: number,
) {
  plate(pen, 0, 0, w, h, 30, CREAM);
  const p = 28;
  set(pen, { size: 30, weight: 640, tight: -0.035 });
  pen.fillStyle = BLACK;
  pen.fillText(model.name, p, 56);
  set(pen, { size: 21, weight: 520, tight: -0.02 });
  pen.fillStyle = "#7a5a40";
  pen.fillText(`${tests[test].label} test`, p, 87);
  pen.save();
  pen.translate(p, pick(216, 244));
  pen.scale(1 - 0.05 * press, 1 - 0.05 * press);
  set(pen, { size: pick(148, 172) });
  pen.fillStyle = mix(BLACK, RUST, press);
  pen.fillText(percent(model.scores[test]!), -8, 0);
  pen.restore();
  if (open <= 0) return;
  const wide = w - 32;
  const page = tests[test].url.replace("https://", "");
  pen.translate(16 + wide / 2, h - 58);
  pen.scale(lerp(0.7, 1, open), lerp(0.7, 1, open));
  pen.globalAlpha = clamp(open * 2);
  plate(pen, -wide / 2, -42, wide, 84, 20, BLACK);
  pen.translate(-wide / 2, 0);
  set(pen, { size: 27, weight: 620, tight: -0.03 });
  pen.fillStyle = CREAM;
  pen.fillText("Tested by Epoch AI", 22, -4);
  // The longest address decides how small it is written.
  const type = { size: 20, weight: 480, tight: -0.01 };
  const fit = Math.min(
    pick(16, 18.5),
    (20 * (wide - 44)) / letters(pen, page, type).wide,
  );
  set(pen, { ...type, size: fit });
  pen.fillStyle = PEACH;
  pen.fillText(
    page.slice(0, Math.round(page.length * part(t, typed, 0.4))),
    22,
    24,
  );
  // An arrow to the page itself.
  pen.translate(wide - 40, -13);
  pen.beginPath();
  pen.moveTo(-9, 9);
  pen.lineTo(9, -9);
  pen.moveTo(-5, -9);
  pen.lineTo(9, -9);
  pen.lineTo(9, 5);
  pen.strokeStyle = ORANGE;
  pen.lineWidth = 4.5;
  pen.lineCap = pen.lineJoin = "round";
  pen.stroke();
}

/* ---- 8. Home ------------------------------------------------------------------------ */
const CELL = pick(56, 50);
const PITCH = [CELL * Math.sqrt(3), CELL * 1.5];
const pattern = (() => {
  const cells: {
    x: number;
    y: number;
    kind: number;
    far: number;
    i: number;
  }[] = [];
  const [x0, y0] = pick([652, -20], [-10, 640]);
  const [cx, cy] = pick([830, 270], [270, 820]);
  for (let row = 0; y0 + row * PITCH[1] < H + CELL; row += 1)
    for (let col = 0; col < 14; col += 1) {
      const x = x0 + (col + (row % 2) / 2) * PITCH[0] + pick(PITCH[0] / 2, 0);
      const y = y0 + row * PITCH[1] + pick(0, CELL);
      if (x > W + CELL) break;
      const i = row * 14 + col;
      cells.push({
        x,
        y,
        i,
        kind: Math.floor(luck(i * 3 + 5) * 7),
        far: Math.hypot(x - cx, y - cy),
      });
    }
  const nearest = cells.reduce((a, b) => (a.far < b.far ? a : b));
  nearest.kind = 0;
  return { cells, nearest };
})();
function emblem(kind: number, r: number) {
  const dots = hexagon(0, 0, r);
  const wedge = (from: number, ink: string) => {
    trace(pen, [
      [0, 0],
      dots[from % 6],
      dots[(from + 1) % 6],
      dots[(from + 2) % 6],
    ]);
    pen.fillStyle = ink;
    pen.fill();
  };
  inside(
    () => trace(pen, dots, r * 0.14),
    () => {
      const all = (ink: string) => plate(pen, -r, -r, 2 * r, 2 * r, 0, ink);
      const disc = (rr: number, ink: string, from = 0, to = Math.PI * 2) => {
        pen.beginPath();
        pen.arc(0, 0, rr, from, to);
        pen.closePath();
        pen.fillStyle = ink;
        pen.fill();
      };
      if (kind === 0) all(ORANGE);
      if (kind === 1) {
        // A block, seen from a corner.
        wedge(3, CREAM);
        wedge(1, ORANGE);
        wedge(5, RUST);
      }
      if (kind === 2) {
        all(CREAM);
        disc(r * 0.46, BLACK);
      }
      if (kind === 3) {
        all(PEACH);
        plate(pen, 0, -r, r, 2 * r, 0, ORANGE);
      }
      if (kind === 4) {
        all(DEEP);
        disc(r * 0.52, ORANGE);
        disc(r * 0.24, DEEP);
      }
      if (kind === 5) {
        all(ORANGE);
        hex(pen, 0, 0, r * 0.52, BLACK);
      }
      if (kind === 6) {
        all(RUST);
        disc(r * 0.6, PEACH, Math.PI, 0);
      }
    },
  );
}
const FIRST = cut.end + 0.42;
const END = pick(
  {
    unit: 6.6,
    x: 52,
    y: 78,
    size: 92,
    claim: [54, 288, 60],
    url: [50, 420, 27],
  },
  {
    unit: 6,
    x: 34,
    y: 120,
    size: 83,
    claim: [34, 330, 64],
    url: [32, 480, 28],
  },
);
const endStep = 0.0625;
tiles.forEach((_, i) => cues.locks.push(FIRST + i * endStep));
cues.pops.push(cut.end + 1.75);
function sceneEnd(t: number) {
  ground(BLACK);
  const s = t - cut.end;
  const { cells, nearest } = pattern;
  // What was the whole picture is one cell of the comb.
  const close = inOut(part(s, 0, 0.5));
  if (close < 1) {
    const r = Math.exp(
      lerp(Math.log(Math.hypot(W, H) * 1.05), Math.log(CELL * 0.95), close),
    );
    const [x, y] = [
      lerp(W / 2, nearest.x, close),
      lerp(H / 2, nearest.y, close),
    ];
    inside(
      () => trace(pen, hexagon(x, y, r), r * 0.14),
      () => {
        sceneCheck(t);
        pen.globalAlpha = smooth(part(close, 0.35, 0.4));
        ground(ORANGE);
        pen.globalAlpha = 1;
      },
    );
  } else
    cells.forEach(({ x, y, kind, far, i }) => {
      const own = x === nearest.x && y === nearest.y;
      const k = own ? 1 : spring(s - 0.36 - far * 0.0009, 9, 9);
      if (k <= 0) return;
      // Now and then one turns over and shows another side.
      const turn = part(s, 1.5 + 0.25 * Math.floor(9 * luck(i + 40)), 0.45);
      const flips = luck(i + 9) < 0.55;
      const face = flips ? Math.abs(Math.cos(Math.PI * inOut(turn))) : 1;
      pen.save();
      pen.translate(x, y);
      pen.scale(k * Math.max(0.02, face), k);
      emblem(flips && turn > 0.5 ? (kind + 3) % 7 : kind, CELL * 0.95);
      pen.restore();
    });
  mark(END, t, FIRST - 0.05, endStep);
  say(pen, t, "UniBench", {
    x: END.x + 14 * END.unit + 24,
    y: END.y + 7 * END.unit + END.size * 0.36,
    size: END.size,
    ink: CREAM,
    at: cut.end + 0.75,
    step: 0.025,
  });
  const [cx, cy, size] = END.claim;
  lines(t, ["AI model scores", "you can check."], cut.end + 1.1, Infinity, {
    x: cx,
    y: cy,
    size,
    ink: CREAM,
    gap: 0.14,
  });
  const [ux, uy, us] = END.url;
  const k = spring(s - 1.7, 11, 11);
  if (k > 0) {
    const type = { size: us, weight: 620, tight: -0.025 };
    const { wide } = letters(pen, "unibench-yc.vercel.app", type);
    const [w, h] = [wide + us * 1.7, us * 2.1];
    pen.save();
    pen.translate(ux + w / 2, uy + h / 2);
    pen.scale(k, k);
    plate(pen, -w / 2, -h / 2, w, h, h / 2, ORANGE);
    set(pen, type);
    pen.fillStyle = BLACK;
    pen.fillText("unibench-yc.vercel.app", -wide / 2, us * 0.35);
    pen.restore();
  }
}

/* ---- The cut ---------------------------------------------------------------------------- */
/** The next picture opens in a cell of the comb. */
function iris(
  k: number,
  x: number,
  y: number,
  from: number,
  before: () => void,
  after: () => void,
  rim?: string,
) {
  if (k <= 0) return before();
  const all = Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) * 1.2;
  if (k >= 1) return after();
  before();
  const at = (z: number) =>
    Math.exp(lerp(Math.log(from), Math.log(all), clamp(z)));
  if (rim) hex(pen, x, y, at(k * 1.16), rim, 0.5 * (1 - k), 0.08);
  const r = at(k);
  inside(() => trace(pen, hexagon(x, y, r, 0.5 * (1 - k)), r * 0.08), after);
}
const order: [number, (t: number) => void][] = [
  [0, sceneAsk],
  [
    cut.count - 0.12,
    (t) =>
      iris(
        smooth(part(t, cut.count - 0.12, 0.5)),
        W / 2,
        H * 0.55,
        6,
        () => sceneAsk(t),
        () => sceneCount(t),
        PEACH,
      ),
  ],
  [cut.name, sceneName],
  [cut.blocks - 0.42, dive],
  [cut.blocks, sceneBlocks],
  [cut.pair, shut],
  [cut.pair + SHUT + 0.2, scenePair],
  [cut.trust, sceneTrust],
  [
    cut.check,
    (t) =>
      iris(
        inOut(part(t, cut.check, 0.5)),
        stop.x,
        stop.y - stop.r * 0.92,
        stop.r,
        () => sceneTrust(t),
        () => sceneCheck(t),
      ),
  ],
  [cut.end, sceneEnd],
];
function draw(t: number) {
  pen.setTransform(2, 0, 0, 2, 0, 0);
  pen.save();
  order.findLast(([at]) => t >= at)![1](t);
  pen.restore();
}

/* ---- The camera --------------------------------------------------------------------------- */
const read = () => pen.getImageData(0, 0, W * 2, H * 2).data;
const sum = new Uint16Array(W * H * 16);
/** Frame `i` as pixels: the mean of `most` moments while the shutter is open. */
function frame(i: number, most = 12) {
  const t = Math.min(cut.over - 1e-3, i / FPS);
  draw(t);
  const first = read();
  draw(t + 0.5 / FPS);
  const last = read();
  const [a, b] = [first, last].map((data) => new Uint32Array(data.buffer));
  let moved = 0;
  for (let p = 0; p < a.length; p += 1) if (a[p] !== b[p]) moved += 1;
  if (!moved) return first;
  // A small thing that moves needs fewer moments than a whole picture.
  const share = moved / a.length;
  const looks =
    share > 0.2 ? most * 1.75 : share > 0.04 ? most : share > 0.008 ? 6 : 3;
  for (let p = 0; p < sum.length; p += 1) sum[p] = first[p] + last[p];
  for (let k = 1; k < looks - 1; k += 1) {
    draw(t + (0.5 * k) / (looks - 1) / FPS);
    const data = read();
    for (let p = 0; p < sum.length; p += 1) sum[p] += data[p];
  }
  for (let p = 0; p < sum.length; p += 1) first[p] = Math.round(sum[p] / looks);
  return first;
}
Object.assign(window, {
  film: { fps: FPS, end: cut.over, ...cues },
  seek: draw,
});
draw(0);
Object.assign(window, { filmReady: true });
// Filming: frame after frame goes to whoever asked, then an empty one.
const ask = new URLSearchParams(location.search);
const span = ask.get("shoot")?.split("-").map(Number);
if (span) {
  const send = (body: BodyInit) =>
    fetch(ask.get("to")!, { method: "POST", body });
  for (let i = span[0]; i < span[1]; i += 1)
    await send(frame(i) as Uint8ClampedArray<ArrayBuffer>);
  await send("");
}
