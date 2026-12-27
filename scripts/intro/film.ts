/*
 * The intro film, cut like a launch video: a fact that stops you, why it
 * matters, then the product in someone's hand.
 *
 *   0 s   two prices, one score          (the hook)
 *   7 s   hundreds of models             (why it matters)
 *  12 s   the real site, used            (three things it does)
 *  40 s   the name
 *
 * Every number is worked out from the site's own data, and every screen is
 * footage of the site itself (takes.mjs). Every picture is a function of the
 * time `seek` is given. scripts/build-intro.mjs films it; to look at a moment
 * by hand run `npm run dev`, open /scripts/intro/index.html, call seek(16).
 */
import {
  TILES,
  clamp,
  dollars,
  lerp,
  models,
  percent,
} from "../../src/front/blocks";
import type { Model } from "../../src/front/blocks";
import { pair, tests } from "../../src/front/data.json";
import timeline from "./timeline.json";

const FPS = 60;
const CUT = timeline.cuts;
const said = Object.fromEntries(timeline.lines.map((line) => [line.id, line]));
const [W, H] = [innerWidth, innerHeight];
const wide = W > H;
const SHARP = 2;
const [ORANGE, BLACK, CREAM] = ["#ff7a1a", "#050403", "#fff6e8"];

/* ---- What it says, from the data ---- */
const [dear, cheap] = [models[pair.old], models[pair.now]];
const fresh = models.filter((m) => m.recent);
const times = Math.round(dear.price! / cheap.price!);
const cents = `${Math.round(cheap.price! * 100)}¢`;

/* ---- Movement ---- */
const part = (t: number, from: number, long: number) =>
  clamp((t - from) / long);
const out = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2);
/** Lands a little past its place and settles, like a thing with weight. */
const spring = (s: number, stiff = 9, turn = 11) =>
  s <= 0 ? 0 : 1 - Math.exp(-stiff * s) * Math.cos(turn * s);

/* ---- Building ---- */
type Child = Node | string;
function make(tag: string, name = "", ...children: Child[]) {
  const el = document.createElement(tag);
  if (name) el.className = name;
  el.append(...children);
  return el;
}
const film = document.querySelector<HTMLElement>("#film")!;

interface Scene {
  el: HTMLElement;
  from: number;
  to: number;
  draw: (t: number) => void;
}
const scenes: Scene[] = [];
/** When something flies, and how many looks blur one picture of it. */
const flying: [number, number, number][] = [];
const flies = (from: number, long = 0.45, looks = 6) =>
  flying.push([from, from + long, looks]);
/** A whole screen pushed away: at first it is too fast for a few looks. */
const pushes = (from: number) => {
  flies(from, 0.12, 20);
  flies(from, 0.45);
};
/** Numbers do not blur into each other: one picture has one number. */
const still = (t: number) => Math.floor(t * FPS + 1e-3) / FPS;

function scene(
  name: string,
  from: number,
  to: number,
  draw: Scene["draw"],
  ...children: Child[]
) {
  const el = make("section", `scene ${name}`, ...children);
  film.append(el);
  scenes.push({ el, from, to, draw });
  return el;
}

/** Lines of words that rise from under their own edge, one after another. */
function words(name: string, lines: string[], at: number, step = 0.07) {
  const spans: HTMLElement[] = [];
  const el = make(
    "div",
    name,
    ...lines.flatMap((line, i) => {
      const parts = line.split(" ").flatMap((word) => {
        const inner = make("span", "", word);
        spans.push(inner);
        return [make("span", "word", inner), " "];
      });
      const row = make("span", "line", ...parts.slice(0, -1));
      return i ? [" ", row] : [row];
    }),
  );
  flies(at, spans.length * step + 0.14, 3);
  return {
    el,
    show(t: number, until = Infinity) {
      el.hidden = t < at || t >= until;
      if (el.hidden) return;
      const leave = part(t, until - 0.16, 0.16) ** 2;
      spans.forEach((span, i) => {
        const up = 1 - out(part(t, at + i * step, 0.55));
        span.style.transform = `translateY(${up * 118 - leave * 118}%)`;
      });
    },
  };
}

/* ---- Honeycomb ---- */
function canvas() {
  const el = document.createElement("canvas");
  el.width = W * SHARP;
  el.height = H * SHARP;
  const pen = el.getContext("2d")!;
  return {
    el,
    pen,
    clear() {
      pen.setTransform(SHARP, 0, 0, SHARP, 0, 0);
      pen.clearRect(0, 0, W, H);
    },
  };
}
function cell(pen: CanvasRenderingContext2D, x: number, y: number, r: number) {
  pen.beginPath();
  for (let k = 0; k < 6; k += 1) {
    const a = (Math.PI / 3) * k + Math.PI / 6;
    pen.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  pen.closePath();
}
/** A filled cell with soft corners. */
function plate(
  pen: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  ink: string,
) {
  if (r <= 0) return;
  cell(pen, x, y, r * 0.86);
  pen.fillStyle = pen.strokeStyle = ink;
  pen.lineJoin = "round";
  pen.lineWidth = r * 0.2;
  pen.fill();
  pen.stroke();
}
/** Middles of cells of radius r in rows of the lengths given. */
function comb(rows: number[], r: number, x: number, y: number) {
  const [dx, dy] = [Math.sqrt(3) * r, 1.5 * r];
  return rows.flatMap((count, j) =>
    Array.from(
      { length: count },
      (_, i) => [x + (i + (j % 2) / 2) * dx, y + j * dy] as [number, number],
    ),
  );
}
/** A scene opens through one cell that grows over the picture. */
function iris(el: HTMLElement, x: number, y: number, t: number, at: number) {
  const s = part(t, at, 0.5);
  if (s >= 1) return void (el.style.clipPath = "");
  const r = Math.hypot(W, H) * 1.25 * s ** 2.2;
  const points = Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 3) * k + Math.PI / 6;
    return `${x + r * Math.cos(a)}px ${y + r * Math.sin(a)}px`;
  });
  el.style.clipPath = `polygon(${points.join()})`;
}
const push = (el: HTMLElement, x: number, y: number) =>
  (el.style.transform = x || y ? `translate(${x}px, ${y}px)` : "");

/* ==== The hook: two prices, one score ==== */
const FIFTEEN = Array.from({ length: Math.ceil(dear.price! / 5) }, () => 5);
const PURSE_R = wide ? 36 : 50;
const purse = wide
  ? comb(FIFTEEN, PURSE_R, 604, 202)
  : comb(FIFTEEN, PURSE_R, 78, 630);

function priced(
  name: string,
  from: number,
  to: number,
  lead: string,
  sum: string,
  whose: Model,
  coins: (pen: CanvasRenderingContext2D, t: number) => void,
) {
  const page = canvas();
  const big = make("div", "sum", sum);
  const el = scene(
    name,
    from,
    to + 0.4,
    (t) => {
      const s = t - from;
      const land = 1 + 0.16 * (1 - spring(s + 0.09, 11, 13)) + 0.012 * s;
      big.style.transform = `scale(${land})`;
      // The next one comes up from below and pushes this one out.
      const [come, go] = [
        from ? 1 - out(part(t, from, 0.4)) : 0,
        out(part(t, to, 0.4)),
      ];
      push(el, 0, come * H - go * H * 0.34);
      page.clear();
      coins(page.pen, s);
    },
    page.el,
    make("div", "lead", lead),
    big,
    make("div", "whose", whose.name),
    make("div", "fine", "for the same amount of writing (a million tokens)"),
  );
  pushes(from);
  pushes(to);
}
/** The places for the coins: as many for both, so that they can be compared. */
function hollow(pen: CanvasRenderingContext2D, ink: string) {
  for (const [x, y] of purse) {
    cell(pen, x, y, PURSE_R * 0.86);
    pen.lineWidth = 1.5;
    pen.strokeStyle = ink;
    pen.stroke();
  }
}
/** One cell is one dollar, as on the site's price page. */
const COIN = 0.055;
const coinAt = (i: number) => 0.1 + i * COIN;
priced(
  "dear orange",
  CUT.dear,
  CUT.cheap,
  "This AI costs",
  dollars(dear.price!),
  dear,
  (pen, s) => {
    hollow(pen, "rgba(5, 4, 3, 0.3)");
    purse.forEach(([x, y], i) =>
      plate(pen, x, y, PURSE_R * 0.93 * spring(s - coinAt(i), 14, 16), BLACK),
    );
  },
);
priced(
  "cheap black",
  CUT.cheap,
  CUT.same,
  "This one costs",
  cents,
  cheap,
  (pen, s) => {
    hollow(pen, "rgba(255, 246, 232, 0.3)");
    // Half a dollar: half of one cell.
    const [x, y] = purse[0];
    const full = cheap.price! * out(part(s, 0.45, 0.5));
    pen.save();
    pen.beginPath();
    pen.rect(x - 99, y + PURSE_R * (1 - 2 * full), 198, 198);
    pen.clip();
    plate(pen, x, y, PURSE_R * 0.93, ORANGE);
    pen.restore();
  },
);

{
  const halves = [dear, cheap].map((model, i) => {
    const number = make("b");
    const el = make(
      "div",
      `half ${i ? "black" : "orange"}`,
      make("span", "", model.name),
      number,
    );
    return { el, number, score: model.scores[0]! };
  });
  const verdict = make(
    "div",
    "verdict",
    "Same score.",
    make("small", "", "on a hard maths test"),
  );
  const at = CUT.same;
  scene(
    "same black",
    at,
    CUT.know,
    (t) => {
      const come = 1 - out(part(t, at, 0.4));
      halves.forEach(({ el, number, score }, i) => {
        const side = (i ? 1 : -1) * come;
        push(el, wide ? (side * W) / 2 : 0, wide ? 0 : (side * H) / 2);
        const up = 1 - (1 - part(still(t), at + 0.05, 0.5)) ** 3;
        number.textContent = percent(score * up);
      });
      const land = spring(t - at - 0.55, 12, 15);
      verdict.style.transform = `translate(-50%, -50%) scale(${land})`;
      verdict.style.visibility = land > 0 ? "" : "hidden";
    },
    ...halves.map((half) => half.el),
    verdict,
  );
  pushes(at);
  flies(at + 0.55, 0.2);
}

{
  const at = CUT.know;
  const shout = words(
    "shout",
    wide
      ? ["How would", "you even", "know?"]
      : ["How", "would you", "even", "know?"],
    at + 0.02,
    0.15,
  );
  scene(
    "know cream",
    at,
    CUT.flood,
    (t) => {
      shout.show(t);
      shout.el.style.transform = `scale(${1 + 0.02 * (t - at)})`;
    },
    shout.el,
  );
}

/* ==== Why it matters: there are so many ==== */
{
  const at = CUT.flood;
  const ROWS = wide ? 9 : 16;
  const HIGH = H / ROWS;
  // The newest are orange and spread through every row.
  const old = models.filter((m) => !m.recent);
  const rows = Array.from({ length: ROWS }, (_, j) => {
    const own = [
      ...fresh.filter((_, i) => i % ROWS === j),
      ...old.filter((_, i) => i % ROWS === j),
    ].sort((a, b) => ((a.name.length * 7) % 11) - ((b.name.length * 7) % 11));
    const el = make("div", "row");
    for (let k = 0; k < 3; k += 1)
      for (const m of own)
        el.append(make(m.recent ? "i" : "span", "", m.name), "   ");
    el.style.top = `${j * HIGH + HIGH / 2 - (wide ? 32 : 34)}px`;
    return el;
  });
  const claim = words(
    "band",
    wide ? ["Hundreds of AI models."] : ["Hundreds of", "AI models."],
    at + 0.12,
    0.09,
  );
  scene(
    "flood black",
    at,
    CUT.count + 0.5,
    (t) => {
      const s = t - at;
      const gone = 300 * s + 230 * s * s;
      rows.forEach((row, j) => {
        const x = j % 2 ? -1500 + gone * 0.9 : -gone * (0.8 + (j % 3) * 0.15);
        row.style.transform = `translateX(${x}px)`;
      });
      claim.el.hidden = false;
      claim.show(Math.max(t, at + 0.12));
      claim.el.style.clipPath = `inset(0 ${100 - 100 * out(part(t, at, 0.4))}% 0 0)`;
    },
    ...rows,
    claim.el,
  );
  flies(at, CUT.count + 0.5 - at, 3);
}

/** Rows of a honeycomb for `n` cells: 8, 7, 8, 7 … for as long as they last. */
function rowsFor(n: number, most: number) {
  const rows: number[] = [];
  for (let left = n, j = 0; left > 0; j += 1) {
    const take = Math.min(left, most - (j % 2));
    rows.push(take);
    left -= take;
  }
  return rows;
}
const TICKS = { at: CUT.count + 0.12, long: 1.1 };
const tick = (i: number) =>
  TICKS.at + TICKS.long * (1 - (1 - (i + 1) / fresh.length) ** 0.62);
{
  const at = CUT.count;
  const page = canvas();
  const tally = make("div", "tally");
  const unit = words(
    "unit",
    ["new AI models", "in the last 3 months."],
    at + 0.5,
    0.05,
  );
  const size = wide ? 34 : 34.5;
  const hive = wide
    ? comb(rowsFor(fresh.length, 7), size, 546, 148)
    : comb(rowsFor(fresh.length, 8), size, 61, 660);
  const el = scene(
    "count orange",
    at,
    CUT.built + 0.5,
    (t) => {
      iris(el, W / 2, H / 2, t, at);
      const seen = fresh.filter((_, i) => still(t) >= tick(i)).length;
      tally.textContent = String(Math.max(1, seen));
      tally.style.transform = `translateY(${8 * Math.exp(-14 * (t - tick(Math.max(0, seen - 1))))}px)`;
      unit.show(t);
      page.clear();
      hive.forEach(([x, y], i) => {
        const land = spring(t - tick(i), 14, 16);
        plate(
          page.pen,
          x,
          y,
          size * 0.93 * land,
          i === fresh.length - 1 ? CREAM : BLACK,
        );
      });
    },
    page.el,
    tally,
    unit.el,
  );
  flies(at, 0.6);
}

/* ==== The name ==== */
/** The official mark; its seven tiles fly in and lock, the light one last. */
function mark(first: number, step: number) {
  const tiles = TILES.map(([x, y]) => {
    const tile = make("i");
    tile.style.left = `${(x / 2.8) * 100}%`;
    tile.style.top = `${(y / 2.8) * 100}%`;
    return tile;
  });
  const locks = TILES.map((_, i) => first + i * step + 0.1);
  flies(first, TILES.length * step + 0.2);
  return {
    el: make("div", "mark", ...tiles),
    locks,
    show(t: number) {
      tiles.forEach((tile, i) => {
        const s = part(t, first + i * step, 0.3);
        const [x, y] = TILES[i];
        const away = 1 - out(s);
        tile.style.opacity = String(Math.min(1, s * 8));
        tile.style.transform =
          s < 1
            ? `translate(${(x - 1) * away * 170}px, ${(y - 1) * away * 170}px) scale(${1 + away * 1.4})`
            : "";
      });
    },
  };
}
const locks: number[] = [];
{
  const at = CUT.built;
  const so = words("so", ["So we built"], at + 0.1, 0.09);
  const seven = mark(at + 0.16, 0.0625);
  const name = words("name", ["UniBench"], at + 0.62);
  locks.push(...seven.locks);
  const el = scene(
    "built black",
    at,
    CUT.one + 0.5,
    (t) => {
      iris(el, W / 2, H * (wide ? 0.5 : 0.46), t, at);
      so.show(t);
      seven.show(t);
      name.show(t);
    },
    so.el,
    seven.el,
    name.el,
  );
  flies(at, 0.5);
}

/* ==== The product, in a hand ==== */
interface Hand {
  from: number;
  to: number;
  hand: {
    at: number;
    until?: number;
    place?: [number, number];
    drag?: [number, number, number, number];
    swipe?: number;
  }[];
  notes: number[];
  spots: Record<string, [number, number, number, number]>;
}
type TakeName = keyof typeof timeline.takes;
const PAGE = wide ? { w: 1180, h: 738 } : { w: 390, h: 844 };
/** Where the screen stands on the picture, and what of the page it shows. */
interface View {
  at: number;
  /** Middle, width, height and corner of the screen. */
  box: [number, number, number, number, number];
  /** The place on the page in its middle, and how large. */
  eye: [number, number, number];
}
const pictures = new Map<string, Promise<HTMLImageElement>>();
function picture(url: string) {
  let one = pictures.get(url);
  if (!one) {
    one = new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = () => fail(new Error(`No picture at ${url}`));
      image.src = url;
    });
    pictures.set(url, one);
    // Only the last few are kept.
    if (pictures.size > 12) pictures.delete(pictures.keys().next().value!);
  }
  return one;
}

const ARROW =
  '<svg viewBox="0 0 34 34" width="46" height="46"><path d="M4 3l22 12.5-10 2.3L11.3 27z" fill="#fff6e8" stroke="#050403" stroke-width="2.6" stroke-linejoin="round"/></svg>';

const loading: Promise<unknown>[] = [];
const taps: number[] = [];
function device(name: TakeName, views: View[]) {
  const take = timeline.takes[name];
  const shift = take.at - take.from;
  const folder = `/footage/${wide ? "wide" : "tall"}/${name}`;
  const screen = document.createElement("img");
  const touch = make("div", "touch");
  const ripple = make("div", "ripple");
  const arrow = make("div", "arrow");
  arrow.innerHTML = ARROW;
  const box = make("div", "device", screen, ripple, wide ? arrow : touch);
  let info: Hand = { ...take, hand: [], notes: [], spots: {} };
  loading.push(
    fetch(`${folder}/hand.json`)
      .then((answer) => answer.json())
      .then((found: Hand) => {
        info = found;
        for (const { at, place, drag } of found.hand)
          if (place || drag) taps.push(at + shift);
      }),
  );
  for (let i = 1; i < views.length; i += 1) flies(views[i].at, 0.7);
  const viewAt = (t: number) => {
    let now = views[0];
    for (const next of views.slice(1)) {
      if (t < next.at) break;
      const s = inOut(part(t, next.at, 0.9));
      now = {
        at: next.at,
        box: now.box.map((v, k) => lerp(v, next.box[k], s)) as View["box"],
        eye: [
          lerp(now.eye[0], next.eye[0], s),
          lerp(now.eye[1], next.eye[1], s),
          now.eye[2] * (next.eye[2] / now.eye[2]) ** s,
        ],
      };
    }
    return now;
  };
  /** The day the page's own date bar begins at. */
  const note = (t: number) =>
    info.notes[
      Math.round(clamp((t - take.at) * FPS, 0, info.notes.length - 1))
    ];
  return {
    el: box,
    note,
    get spots() {
      return info.spots;
    },
    /** Stage place of a place on the page, at `t`. */
    async show(t: number, tilt = 0, dx = 0, dy = 0) {
      const { box: b, eye } = viewAt(t);
      const [mx, my, w, h, r] = b;
      const z = eye[2] * (1 + 0.006 * (t - views[0].at));
      const frames = Math.round((take.to - take.from) * FPS);
      const i = Math.floor(clamp((t - take.at) * FPS + 1e-4, 0, frames - 1));
      const shot = await picture(`${folder}/${String(i).padStart(5, "0")}.jpg`);
      if (screen.src !== shot.src) {
        screen.src = shot.src;
        await screen.decode();
      }
      Object.assign(box.style, {
        width: `${w}px`,
        height: `${h}px`,
        borderRadius: `${r}px`,
        transform:
          `translate(${mx - w / 2 + dx}px, ${my - h / 2 + dy}px)` +
          (tilt
            ? ` perspective(1500px) rotateX(${tilt * 32}deg) rotateZ(${tilt * -5}deg)`
            : ""),
      });
      const [x0, y0] = [w / 2 - eye[0] * z, h / 2 - eye[1] * z];
      screen.style.width = `${PAGE.w}px`;
      screen.style.height = `${PAGE.h}px`;
      screen.style.transform = `translate(${x0}px, ${y0}px) scale(${z})`;
      const on = (x: number, y: number) =>
        `translate(${x0 + x * z}px, ${y0 + y * z}px)`;

      // The hand.
      const s = t - shift;
      let place: [number, number] | null = null;
      let [near, press, wave] = [0, 0, -1];
      const rest = wide ? [PAGE.w * 0.56, PAGE.h * 0.8] : null;
      let spot = rest as [number, number] | null;
      for (const deed of info.hand) {
        const end = deed.until ?? deed.at + (deed.swipe ?? 0.1);
        if (deed.place || deed.drag) {
          const goal = deed.place ?? [deed.drag![0], deed.drag![1]];
          if (spot && s < deed.at) {
            const go = inOut(part(s, deed.at - 0.55, 0.5));
            spot = [lerp(spot[0], goal[0], go), lerp(spot[1], goal[1], go)];
            if (go < 1) break;
          } else spot = [goal[0], goal[1]];
        }
        if (s < deed.at - 0.22) break;
        if (deed.drag) {
          const [ax, ay, bx, by] = deed.drag;
          const e = part(s, deed.at, end - deed.at);
          const along = e < 0.5 ? 4 * e ** 3 : 1 - (-2 * e + 2) ** 3 / 2;
          place = [lerp(ax, bx, along), lerp(ay, by, e)];
          if (spot) spot = [...place];
        } else if (deed.swipe) {
          const e = out(part(s, deed.at, deed.swipe));
          place = [PAGE.w * 0.62, PAGE.h * (0.74 - 0.34 * e)];
          if (wide) continue;
        } else place = deed.place!;
        near = part(s, deed.at - 0.2, 0.16) * (1 - part(s, end, 0.22));
        press = part(s, deed.at - 0.05, 0.05) * (1 - part(s, end, 0.12));
        wave = deed.swipe ? -1 : part(s, deed.at, 0.5);
      }
      touch.style.opacity = String(place ? near : 0);
      if (place)
        touch.style.transform = `${on(...place)} scale(${1.25 - 0.4 * press})`;
      if (spot)
        arrow.style.transform = `${on(...spot)} scale(${1.15 - 0.2 * press})`;
      const seen = place && wave > 0 && wave < 1;
      ripple.style.opacity = seen ? String(1 - wave) : "0";
      if (seen)
        ripple.style.transform = `${on(...place!)} scale(${1 + 1.7 * out(wave)})`;
      return {
        on: (x: number, y: number) =>
          [mx - w / 2 + x0 + x * z, my - h / 2 + y0 + y * z] as const,
        z,
      };
    },
  };
}

/** A phone whose foot is out of the picture; and a screen near enough to read. */
const PHONE: View["box"] = wide
  ? [480, 128 + 300, 900, 600, 22]
  : [270, 270 + 402, 372, 805, 50];
const NEAR: View["box"] = wide
  ? [480, 128 + 198, 896, 396, 26]
  : [270, 270 + 334, 484, 668, 46];
const whole: View["eye"] = wide
  ? [PAGE.w / 2, 393, 900 / 1180]
  : [195, 422, 372 / 390];

const head = (lines: string[], at: number, until: number, step?: number) => {
  const one = words("head", lines, at, step);
  return { el: one.el, show: (t: number) => one.show(t, until) };
};

{
  const from = CUT.one;
  const tested = tests.map((test) => test.label);
  const says = [
    head(["Every model,", "in one picture."], from + 0.25, CUT.taller),
    head(["Taller means", "better."], CUT.taller, CUT.tests),
    // The three the voice names; the hand is on each as it is said.
    head(["Maths."], CUT.tests, CUT.tests + 0.5),
    head([`${tested[1]}.`], CUT.tests + 0.5, CUT.tests + 1.15),
    head([`${tested[2]}.`], CUT.tests + 1.15, CUT.price),
    head(["Line them up", "by price."], CUT.price + 0.1, CUT.pair),
    head(["There", "they are."], CUT.pair, CUT.pair + 0.85),
    head(["Same height."], CUT.pair + 0.85, CUT.new + 0.4),
  ];
  const lot = make("div", "head tag", `${times}× the price.`);
  flies(CUT.pair + 1.75, 0.2);
  const phone = device("pick", [
    { at: from, box: PHONE, eye: whole },
    {
      at: CUT.taller - 0.1,
      box: NEAR,
      eye: wide ? [806, 418, 1.2] : [205, 453, 1.46],
    },
    {
      at: CUT.tests - 0.35,
      box: NEAR,
      eye: wide ? [590, 334, 0.76] : [195, 508, 1.28],
    },
    {
      at: CUT.price + 0.2,
      box: NEAR,
      eye: wide ? [590, 528, 1] : [195, 517, 1.16],
    },
    {
      at: CUT.pair,
      box: NEAR,
      eye: wide ? [485, 508, 1.25] : [146, 490, 1.55],
    },
  ]);
  const el = scene(
    "orange",
    from,
    CUT.new + 0.45,
    async (t) => {
      iris(el, wide ? 220 : W / 2, wide ? H / 2 : H * 0.46, t, from);
      for (const line of says) line.show(t);
      const land = spring(t - CUT.pair - 1.75, 12, 14);
      lot.style.visibility = land > 0.02 ? "" : "hidden";
      lot.style.transform = `scale(${land})`;
      const rise = spring(t - from - 0.12, 6, 5);
      await phone.show(t, 1 - Math.min(1, rise), 0, (1 - rise) * H * 0.9);
      push(el, -out(part(t, CUT.new, 0.45)) * W, 0);
    },
    ...says.map((line) => line.el),
    lot,
    phone.el,
  );
  flies(from, 0.9);
  pushes(CUT.new);
}

{
  const from = CUT.new;
  const drag = [
    timeline.takes.range.at - timeline.takes.range.from + 26.9,
    timeline.takes.range.at - timeline.takes.range.from + 28.9,
  ];
  const says = [
    head(["AI gets", "old fast."], from + 0.15, from + 1.45),
    head(["Start with", "the newest."], from + 1.45, CUT.back),
  ];
  const tally = make("div", "head");
  const phone = device("range", [
    { at: from, box: PHONE, eye: whole },
    {
      at: from + 1.5,
      box: NEAR,
      eye: wide ? [690, 544, 1.02] : [195, 566, 1.22],
    },
  ]);
  const el = scene(
    "cream",
    from,
    CUT.trust,
    async (t) => {
      push(el, (1 - out(part(t, from, 0.45))) * W, 0);
      for (const line of says) line.show(t);
      await phone.show(t);
      tally.hidden = t < CUT.back;
      if (tally.hidden) return;
      // As many as the page has between its own handle and today.
      const day = phone.note(still(t));
      const inside = models.filter((m) => m.day >= day).length;
      tally.replaceChildren(
        make("span", "line", `${inside} models.`),
        " ",
        make("span", "line", t > drag[1] ? "All of them." : "Just drag."),
      );
      const up = 1 - out(part(t, CUT.back, 0.5));
      tally.style.transform = `translateY(${up * -240}px)`;
    },
    ...says.map((line) => line.el),
    tally,
    phone.el,
  );
  flies(from, 0.45);
  flies(CUT.back, 0.3);
}

/* ==== The one line to keep ==== */
{
  const at = CUT.trust;
  const please = words("lead", ["Oh, and please."], at + 0.1, 0.1);
  const shout = words(
    "shout",
    wide ? ["Don’t", "trust us."] : ["Don’t", "trust", "us."],
    said.trust.at,
    0.16,
  );
  scene(
    "orange plea",
    at,
    CUT.check,
    (t) => {
      please.show(t);
      shout.show(t);
      shout.el.style.transform = `scale(${1 + 0.02 * (t - at)})`;
    },
    please.el,
    shout.el,
  );
}
{
  const at = CUT.check;
  const shout = words("shout", ["Check."], at + 0.02);
  shout.el.querySelector(".word > span")!.innerHTML =
    'Check<b class="hot">.</b>';
  scene(
    "black check",
    at,
    CUT.who,
    (t) => {
      shout.show(t, CUT.who);
      shout.el.style.transform = `scale(${1 + 0.05 * (t - at)})`;
    },
    shout.el,
  );
}

{
  const from = CUT.who;
  const says = [
    head(["Tap a", "number."], from + 0.05, from + 1.05),
    head(["See who", "tested it."], from + 1.05, CUT.blank),
  ];
  const ring = make("div", "ringed");
  const phone = device("proof", [
    {
      at: from - 0.4,
      box: NEAR,
      eye: wide ? [821, 300, 1.25] : [195, 330, 1.36],
    },
    {
      at: from + 0.75,
      box: NEAR,
      eye: wide ? [300, 420, 1.5] : [195, 585, 1.32],
    },
  ]);
  scene(
    "orange",
    from,
    CUT.blank,
    async (t) => {
      for (const line of says) line.show(t);
      const rise = spring(t - from + 0.05, 9, 7);
      const { on, z } = await phone.show(t, 0, 0, (1 - rise) * H * 0.8);
      const row = phone.spots.tester;
      const s = spring(t - from - 1.35, 11, 12);
      ring.hidden = !row || s <= 0;
      if (ring.hidden) return;
      const [x, y] = on(row[0] - 9, row[1] + 4);
      Object.assign(ring.style, {
        width: `${182 * z}px`,
        height: `${(row[3] - 8) * z}px`,
        transform: `translate(${x}px, ${y}px) scale(${1.18 - 0.18 * s})`,
        opacity: String(Math.min(1, s * 2)),
      });
    },
    ...says.map((line) => line.el),
    phone.el,
    ring,
  );
  flies(from, 0.6);
}

/* ==== Nobody tested it? ==== */
{
  const from = CUT.blank;
  const page = canvas();
  const { pen } = page;
  const [r, across] = wide ? [104, 8] : [92, 6];
  // The newest models in a hive, each with its score on the maths test. The
  // one we look at has none yet.
  const none = fresh.filter((m) => m.scores[0] === null).at(-1)!;
  const others = fresh.filter((m) => m !== none);
  const spots = comb(rowsFor(fresh.length, across), r, 0, 0);
  const at = 3 * across;
  const order = [...others.slice(0, at), none, ...others.slice(at)];
  const says = [
    head(["Nobody", "tested it?"], from + 0.1, from + 1.15),
    head(["We leave", "it blank."], from + 1.15, CUT.end),
  ];
  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    wide = -0.055,
  ) => {
    pen.font = `${weight} ${size}px Inter`;
    pen.letterSpacing = `${wide * size}px`;
    pen.fillText(text, x + (wide * size) / 2, y);
  };
  scene(
    "black blank",
    from,
    CUT.end + 0.5,
    (t) => {
      for (const line of says) line.show(t);
      page.clear();
      pen.save();
      pen.beginPath();
      pen.rect(0, wide ? 124 : 262, W, H);
      pen.clip();
      const near = inOut(part(t, from + 0.15, 1.5));
      const [hx, hy] = spots[at];
      const z = lerp(0.86, wide ? 1.12 : 1.42, near) * (1 + 0.01 * (t - from));
      const eye = [
        lerp(hx + (wide ? 420 : 260), hx, near),
        lerp(hy - 120, hy, near),
      ];
      const [mx, my] = [W / 2, wide ? 340 : 612];
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      spots.forEach(([px, py], i) => {
        const model = order[i];
        const x = mx + (px - eye[0]) * z;
        const y = my + (py - eye[1]) * z;
        if (x < -200 || x > W + 200 || y < -200 || y > H + 200) return;
        const size = r * z;
        const score = model.scores[0];
        if (score === null) {
          const own = model === none;
          cell(pen, x, y, size * 0.89);
          pen.lineJoin = "round";
          pen.lineWidth = own ? 3.5 : 2;
          pen.strokeStyle = own ? CREAM : "rgba(255, 246, 232, 0.4)";
          pen.stroke();
          if (own) {
            pen.fillStyle = CREAM;
            write(model.name, x, y - size * 0.1, size * 0.17, 620, -0.03);
            pen.fillStyle = "#a8a09a";
            write(
              "No maths score yet",
              x,
              y + size * 0.16,
              size * 0.15,
              500,
              -0.02,
            );
          }
          return;
        }
        plate(
          pen,
          x,
          y,
          size * 0.95,
          `rgb(${[255, lerp(96, 146, (score - 40) / 60), lerp(8, 54, (score - 40) / 60)].map(Math.round)})`,
        );
        pen.fillStyle = BLACK;
        write(percent(score), x, y - size * 0.08, size * 0.5, 680);
        write(model.name, x, y + size * 0.36, size * 0.125, 560, -0.02);
      });
      pen.restore();
    },
    page.el,
    ...says.map((line) => line.el),
  );
  flies(from, 1.7);
}

/* ==== The end ==== */
{
  const at = CUT.end;
  const seven = mark(at + 0.14, 0.0625);
  const name = words("name", ["UniBench"], at + 0.5);
  const promise = words(
    "promise",
    ["AI model scores", "you can check."],
    said.end.at + 1.0,
    0.09,
  );
  const address = make("div", "address", "unibench-yc.vercel.app");
  locks.push(...seven.locks);
  const el = scene(
    "end black",
    at,
    CUT.over + 1,
    (t) => {
      iris(el, W / 2, wide ? 300 : 612, t, at);
      seven.show(t);
      name.show(t);
      promise.show(t);
      const land = spring(t - at - 2.35, 10, 11);
      address.style.transform = `translate(-50%, 0) scale(${land})`;
      address.style.visibility = land > 0.02 ? "" : "hidden";
    },
    seven.el,
    name.el,
    promise.el,
    address,
  );
  flies(at, 0.5);
  flies(at + 2.35, 0.25);
}

/* ---- Showing a moment ---- */
async function seek(t: number) {
  await Promise.all(
    scenes.map(async ({ el, from, to, draw }) => {
      el.hidden = t < from || t >= to;
      if (!el.hidden) await draw(t);
    }),
  );
}
declare global {
  interface Window {
    seek: typeof seek;
    film: unknown;
    filmReady: Promise<void>;
  }
}
window.seek = seek;
window.filmReady = (async () => {
  await document.fonts.load("620 40px Inter");
  await document.fonts.ready;
  await Promise.all(loading);
  window.film = {
    fps: FPS,
    end: CUT.over,
    flying,
    // What can be heard: coins, counted models, tiles, taps and pulls.
    coins: purse.map((_, i) => coinAt(i)),
    ticks: fresh.map((_, i) => tick(i)),
    locks,
    taps,
  };
  await seek(0);
})();
