/*
 * The intro film: a friend texts you a score, you ask two questions, and the
 * real site answers them. The site plays itself in a frame; the film only
 * scrolls it and taps it. Everything is a function of the time `seek` is
 * given, except the site, which is walked forward one tick at a time.
 *
 *   scripts/build-intro.mjs films it. To look at a moment by hand, run
 *   `npm run dev`, open /scripts/intro/index.html and call seek(16).
 */
import front from "../../src/front/data.json";
import { evidence } from "./evidence";
import timeline from "./timeline.json";

/** The company mark (scripts/build-brand.mjs): seven tiles in the order they
    light. The last one is white-hot. */
const LIT = [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0]];
const [TILE, STEP, MARK] = [4, 5, 14];

const at = Object.fromEntries(
  timeline.lines.map((line) => [line.id, line.at]),
) as Record<string, number>;
/** The moments the pictures and the music share, in seconds. */
const CUT = timeline.cuts;

const [board] = front.boards;
const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const wide = innerWidth > innerHeight;
const [W, H] = [innerWidth, innerHeight];

/* ---- Movement ---- */
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const part = (t: number, from: number, long: number) =>
  clamp((t - from) / long);
const mix = (a: number, b: number, x: number) => a + (b - a) * x;
const out = (x: number) => 1 - (1 - x) ** 4;
const inOut = (x: number) =>
  x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2;
/** Arrives a little too far and comes back, once. */
const spring = (x: number) =>
  x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-7 * x) * Math.cos(9 * x) * (1 - x);
const put = (
  node: HTMLElement,
  { x = 0, y = 0, scale = 1, seen = 1 },
) => {
  node.hidden = seen <= 0.001;
  node.style.opacity = seen.toFixed(4);
  node.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(4)})`;
};
/** The first letters of a line, and a block cursor while it is being typed. */
const type = (node: HTMLElement, text: string, done: number, cursor: boolean) => {
  node.textContent = text.slice(0, Math.round(text.length * clamp(done)));
  node.classList.toggle("typing", cursor);
};
const blink = (t: number) => t % 0.9 < 0.55;

/* ---- 1. The chat ---- */
const chat = el("#chat");
const rows = ["news", "score", "good", "who"].map((name, i) => ({
  node: el(`[data-name="${name}"]`),
  time: [at.friend + 0.9, at.friend + 3.05, at.good + 0.5, at.who + 0.36][i],
  high: 0,
}));
const typing = el('[data-name="typing"]');
const GAP = 18;
function drawChat(t: number) {
  const seen = t < CUT.slam + 0.4;
  chat.hidden = !seen;
  if (!seen) return;
  let y = 0;
  let centre = 0;
  rows.forEach((row, i) => {
    const arrive = part(t, row.time, 0.55);
    row.node.hidden = arrive <= 0;
    row.node.style.top = `${y}px`;
    const bubble = row.node.querySelector<HTMLElement>(".bubble")!;
    bubble.style.transform = `translateY(${((1 - out(arrive)) * 26).toFixed(2)}px) scale(${mix(0.86, 1, spring(arrive)).toFixed(4)})`;
    row.node.style.opacity = part(t, row.time, 0.1).toFixed(3);
    // The one who is talking keeps the face; an older message has none.
    const face = row.node.querySelector<HTMLElement>(".face");
    if (face)
      face.style.visibility =
        i === 0 && t >= rows[1].time - 1.05 ? "hidden" : "visible";
    y += row.high + GAP + (i === 1 ? 14 : 0);
    centre = mix(centre, y - GAP, out(arrive));
  });
  // Three tiles while the friend is writing.
  const dots = [
    { from: -1, to: rows[0].time, top: 0 },
    { from: rows[1].time - 1.05, to: rows[1].time, top: rows[0].high + GAP },
  ].find((d) => t >= d.from && t < d.to);
  typing.hidden = !dots;
  if (dots) {
    typing.style.top = `${dots.top}px`;
    typing.style.opacity = part(t, dots.from, 0.15).toFixed(3);
    typing.querySelectorAll<HTMLElement>("b").forEach((b, i) => {
      const beat = Math.max(0, Math.sin(t * 7.5 - i * 0.9));
      b.style.transform = `translateY(${(-7 * beat).toFixed(2)}px)`;
      b.style.opacity = (0.4 + 0.6 * beat).toFixed(3);
    });
    centre = mix(centre, dots.top + 64, out(part(t, dots.from, 0.5)));
  }
  const tall = Math.max(centre, 64);
  const drift = (wide ? 0.88 : 1) * (1 + t * 0.0035);
  chat.style.transform = `translate(-50%, ${((H - tall) / 2 - (wide ? 0 : 20)).toFixed(2)}px) scale(${drift.toFixed(4)})`;
  chat.style.transformOrigin = `50% ${tall / 2}px`;
}

/* ---- 2. The question takes the screen, then becomes the company mark ---- */
const slam = el("#slam");
const words = slam.querySelector("span")!;
words.textContent = wide ? "Says who?" : "Says\nwho?";
const mark = el("#mark");
const CELLS = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => [x, y]));
const tiles = CELLS.map(([x, y]) => {
  const node = document.createElement("i");
  mark.append(node);
  return { node, x, y, turn: LIT.findIndex(([a, b]) => a === x && b === y) };
});
const name = el("#name");
const NAME = "UniBench";
/** Where the mark stands: its size, and its top left corner. */
const signs = wide
  ? { first: { size: 182, y: 122 }, last: { size: 84, y: 76 } }
  : { first: { size: 238, y: 300 }, last: { size: 76, y: 318 } };
const markAt = { x: (W - signs.first.size) / 2, y: signs.first.y };
let from = { left: 0, top: 0, width: 0, height: 0 };

function drawMark(t: number) {
  // The bubble grows until it is all there is.
  const grow = inOut(part(t, CUT.slam - 0.16, 0.3));
  slam.hidden = grow <= 0 || t >= CUT.mark;
  if (!slam.hidden) {
    const side = (a: number, b: number) => `${mix(a, b, grow).toFixed(1)}px`;
    slam.style.clipPath = `inset(${side(from.top, 0)} ${side(W - from.left - from.width, 0)} ${side(H - from.top - from.height, 0)} ${side(from.left, 0)})`;
    const push = 1 + 0.05 * part(t, CUT.slam, 1.3);
    words.style.left = `${mix(from.left + from.width / 2, W / 2, grow).toFixed(1)}px`;
    words.style.top = `${mix(from.top + from.height / 2, H / 2, grow).toFixed(1)}px`;
    words.style.transform = `translate(-50%, -52%) scale(${(mix(wide ? 0.2 : 0.15, 1, grow) * push).toFixed(4)})`;
  }

  const ends = t >= CUT.end;
  const seen = (t >= CUT.mark && t < CUT.site + 0.12) || ends;
  mark.hidden = !seen;
  if (seen) {
    const sign = ends ? signs.last : signs.first;
    const unit = sign.size / MARK;
    // The name's capitals are two thirds of the mark (docs/brand).
    const size = (sign.size * 2) / 3 / 0.698;
    const long = sign.size * 1.5 + NAME.length * 0.6 * size;
    const left = (W - (ends ? long : sign.size)) / 2;
    for (const { node, x, y, turn } of tiles) {
      const goal = {
        x: left + x * STEP * unit,
        y: sign.y + y * STEP * unit,
        side: TILE * unit,
      };
      const hot = turn === LIT.length - 1;
      if (ends) {
        // As in company/animation: white-hot, then ember, in the pen's order.
        const lit = part(t, CUT.end + turn * 0.09, 0.26);
        node.hidden = turn < 0 || lit <= 0;
        node.style.transform = `translate(${goal.x}px, ${goal.y}px)`;
        node.style.width = node.style.height = `${goal.side}px`;
        node.style.background = hot
          ? "var(--hot)"
          : `color-mix(in srgb, var(--ember) ${(lit * 100).toFixed(1)}%, var(--hot))`;
        continue;
      }
      // Nine pieces of the full screen shrink into their places.
      const go = inOut(part(t, CUT.mark + Math.max(turn, 0) * 0.035, 0.62));
      const [w, h] = [mix(W / 3 + 1, goal.side, go), mix(H / 3 + 1, goal.side, go)];
      node.hidden = turn < 0 && go >= 0.6;
      node.style.opacity = turn < 0 ? (1 - part(go, 0.05, 0.5)).toFixed(3) : "1";
      node.style.width = `${w}px`;
      node.style.height = `${h}px`;
      node.style.transform = `translate(${mix((x * W) / 3, goal.x, go)}px, ${mix((y * H) / 3, goal.y, go)}px)`;
      node.style.background = hot
        ? `color-mix(in srgb, var(--hot) ${(part(go, 0.55, 0.4) * 100).toFixed(1)}%, var(--ember))`
        : "var(--ember)";
    }
    // The name beside or under it is typed.
    const begin = ends ? CUT.end + 0.42 : CUT.mark + 0.62;
    const done = part(t, begin, NAME.length * 0.055);
    const gone = ends ? 0 : part(t, CUT.site - 0.22, 0.2);
    name.hidden = done <= 0 || gone >= 1;
    name.style.opacity = (1 - gone).toFixed(3);
    type(name, NAME, done, done < 1);
    if (ends) {
      name.style.fontSize = `${size}px`;
      name.style.left = `${left + sign.size * 1.5}px`;
      name.style.top = `${sign.y + sign.size / 2 - size * 0.49}px`;
    } else {
      name.style.fontSize = "";
      name.style.left = `${(W - NAME.length * 62 * 0.6) / 2}px`;
      name.style.top = `${sign.y + sign.size + 34}px`;
    }
  } else name.hidden = true;
}

/* ---- 3. The site ---- */
const site = el("#site");
const frame = el<HTMLIFrameElement>("#site iframe");
const PAGE = wide ? { w: 1120, h: 630 } : { w: 390, h: 390 * (H / W) };
site.style.width = `${PAGE.w}px`;
site.style.height = `${PAGE.h}px`;
/** Its clock starts a moment before it is seen. */
const WAKE = CUT.site - 0.5;
interface Site extends Window {
  clock: number;
  queue: ((time: number) => void)[];
}
const page = () => frame.contentWindow as unknown as Site & typeof globalThis;
const find = (selector: string) =>
  page().document.querySelector<HTMLElement>(selector)!;
const boxOf = (selector: string) => find(selector).getBoundingClientRect();

interface View {
  x: number;
  y: number;
  w: number;
}
/** From one view to another: the zoom is even, and aims at one fixed point. */
const between = (a: View, b: View, x: number): View => {
  const w = a.w * (b.w / a.w) ** x;
  const share = Math.abs(b.w - a.w) < 0.5 ? x : (w - a.w) / (b.w - a.w);
  return { x: mix(a.x, b.x, share), y: mix(a.y, b.y, share), w };
};
const whole: View = { x: PAGE.w / 2, y: PAGE.h / 2, w: PAGE.w };
let views: Record<"brand" | "board" | "trace", View>;
let tabAt = { x: 0, y: 0 };
let stops = [0, 0];

/** Every animation of the site follows the film's clock as well. */
const running = new Map<Animation, number>();
function tick(ms: number) {
  const win = page();
  win.clock = ms;
  const scroll = inOut(part(ms / 1000 + WAKE, CUT.flight, 1.7));
  const y = mix(stops[0], stops[1], scroll);
  if (Math.abs(win.scrollY - y) > 0.01) win.scrollTo({ top: y, behavior: "instant" });
  const due = win.queue;
  win.queue = [];
  for (const run of due) run(ms);
  for (const animation of win.document.getAnimations()) {
    // The bar that follows the scroll keeps doing so.
    if (animation.timeline !== win.document.timeline) continue;
    if (!running.has(animation)) {
      animation.pause();
      running.set(animation, ms);
    }
    const passed = ms - running.get(animation)!;
    const end = animation.effect?.getComputedTiming().endTime as number;
    if (passed >= end) animation.finish();
    else animation.currentTime = passed;
  }
}

let site_ms = 0;
let tapped = false;
/** The report the site links to, as its button has it. */
const LINK = `${board.url.replace(/^https:\/\/|\/$/g, "")} ↗`;
const TAP = { tab: at.pick + 0.72, link: at.source + 3.7 };
function runSite(t: number) {
  const goal = Math.max(0, Math.min(t, CUT.blank + 0.4) - WAKE) * 1000;
  while (site_ms < goal - 0.01) {
    site_ms = Math.min(goal, site_ms + 1000 / 60);
    if (!tapped && site_ms / 1000 + WAKE >= TAP.tab) {
      tapped = true;
      find(".front-skills button").click();
    }
    tick(site_ms);
  }
}

const shade = el("#shade");
const look = el("#look");
const tap = el("#tap");
const ask = el("#ask");
const answer = el("#answer");
function drawSite(t: number) {
  runSite(t);
  const seen = part(t, CUT.site, 0.12) * (1 - part(t, CUT.blank - 0.2, 0.2));
  // Out of sight, but laid out: the site measures itself.
  site.style.visibility = seen > 0 ? "visible" : "hidden";
  site.style.opacity = seen.toFixed(3);
  shade.hidden = look.hidden = tap.hidden = seen <= 0;
  ask.hidden = answer.hidden = seen <= 0;
  if (seen <= 0) return;

  const close = at.pick + 1.55;
  let view = between(views.brand, whole, inOut(part(t, CUT.site - 0.05, 1.05)));
  view = between(view, views.board, inOut(part(t, close, 1.25)));
  view = between(view, whole, inOut(part(t, CUT.flight - 0.25, 0.9)));
  view = between(view, views.trace, inOut(part(t, CUT.flight + 0.95, 1.1)));
  // It never stands quite still.
  const drift =
    1 -
    0.022 * part(t, close + 1, CUT.flight - close - 1) * (1 - part(t, CUT.flight - 0.25, 0.9)) -
    0.022 * part(t, CUT.flight + 1.8, CUT.blank - CUT.flight - 1.8);
  const zoom = W / (view.w * drift);
  site.style.transform = `translate(${(W / 2 - view.x * zoom).toFixed(3)}px, ${(H / 2 - view.y * zoom).toFixed(3)}px) scale(${zoom.toFixed(5)})`;
  const onFilm = (x: number, y: number) => ({
    x: W / 2 + (x - view.x) * zoom,
    y: H / 2 + (y - view.y) * zoom,
  });

  // Question, picture, answer: the chat goes on around the site.
  const leaving = 1 - part(t, CUT.flight - 0.1, 0.25);
  const first = part(t, close + 0.55, 0.5) * leaving;
  const second = part(t, CUT.flight + 1.35, 0.5);
  const good = t < CUT.flight + 0.6;
  // Wide, the source fills the frame and the talk fits between its parts.
  const room = wide && !good;
  shade.style.opacity = (room ? 0 : Math.max(part(t, close + 0.15, 0.45) * leaving, part(t, CUT.flight + 0.85, 0.4))).toFixed(3);
  ask.style.cssText = answer.style.cssText = "";
  if (room) {
    const [facts, go] = [boxOf(".trace-facts"), boxOf(".trace-go a")];
    const [over, below] = [onFilm(facts.right, facts.top), onFilm(go.left, go.bottom)];
    ask.style.left = "auto";
    ask.style.right = `${W - over.x}px`;
    ask.style.top = `${over.y - ask.offsetHeight - 26}px`;
    answer.style.left = `${below.x}px`;
    answer.style.top = `${below.y + 16}px`;
  }
  const shown = boxOf(t < CUT.flight + 0.6 ? ".front-board" : ".trace-tile");
  const under = boxOf(t < CUT.flight + 0.6 ? ".front-board" : ".trace-go a");
  const top = onFilm(shown.left, shown.top);
  const low = onFilm(under.right, under.bottom);
  shade.style.setProperty("--top", `${top.y.toFixed(1)}px`);
  shade.style.setProperty("--low", `${low.y.toFixed(1)}px`);
  shade.style.setProperty("--side", `${top.x.toFixed(1)}px`);
  ask.textContent = good ? "Is that good?" : "Says who?";
  const asked = good ? first : second;
  put(ask, { seen: part(asked, 0, 0.25), y: (1 - out(asked)) * 20, scale: mix(0.88, 1, spring(asked)) });
  const linked = t >= TAP.link + 0.12;
  answer.textContent = good
    ? "Best one here."
    : linked
      ? LINK
      : "OpenAI’s own report.";
  answer.classList.toggle("link", linked && !good);
  const told = good
    ? part(t, at.pick + 4.5, 0.5) * (1 - part(t, CUT.flight - 0.1, 0.2))
    : linked
      ? part(t, TAP.link + 0.12, 0.5)
      : part(t, at.source + 1.5, 0.5);
  put(answer, { seen: part(told, 0, 0.25), y: (1 - out(told)) * 20, scale: mix(0.88, 1, spring(told)) });

  // Four corners close on the top row, then on the report.
  const focus = [
    { of: ".front-board li a", from: at.pick + 3.0, to: CUT.flight - 0.15, dim: 0.5 },
    { of: ".trace-facts div:nth-child(3)", from: at.source + 1.35, to: TAP.link - 0.5, dim: 0.5 },
  ].find((f) => t >= f.from && t < f.to);
  look.hidden = !focus;
  if (focus) {
    const box = boxOf(focus.of);
    const pad = 7 + 26 * (1 - out(part(t, focus.from, 0.4)));
    const a = onFilm(box.left, box.top);
    const b = onFilm(box.right, box.bottom);
    const fade = part(t, focus.from, 0.15) * (1 - part(t, focus.to - 0.2, 0.2));
    look.style.opacity = fade.toFixed(3);
    look.style.setProperty("--dim", (focus.dim * fade).toFixed(3));
    look.style.left = `${a.x - pad}px`;
    look.style.top = `${a.y - pad}px`;
    look.style.width = `${b.x - a.x + pad * 2}px`;
    look.style.height = `${b.y - a.y + pad * 2}px`;
  }

  // A finger comes in, presses, and a square ring runs out from it.
  const press = [TAP.tab, TAP.link].find((time) => t > time - 0.55 && t < time + 0.55);
  tap.hidden = press === undefined;
  if (press !== undefined) {
    let goal = tabAt;
    if (press === TAP.link) {
      const box = boxOf(".trace-go a");
      goal = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    }
    const spot = onFilm(goal.x, goal.y);
    const come = out(part(t, press - 0.55, 0.5));
    const down = part(t, press - 0.09, 0.09) * (1 - part(t, press + 0.05, 0.16));
    const [finger, ring] = tap.children as unknown as HTMLElement[];
    tap.style.transform = `translate(${(spot.x + (1 - come) * 90).toFixed(2)}px, ${(spot.y + (1 - come) * 130).toFixed(2)}px)`;
    finger.style.opacity = (come * (1 - part(t, press + 0.2, 0.25))).toFixed(3);
    finger.style.transform = `scale(${(1 - 0.28 * down).toFixed(4)})`;
    const run = part(t, press, 0.5);
    ring.style.opacity = (run > 0 ? 1 - run : 0).toFixed(3);
    ring.style.transform = `scale(${mix(0.8, 2.3, out(run)).toFixed(4)})`;
  }
}

/* ---- 4. The blank ---- */
const blank = el("#blank");
const grid = blank.querySelector<HTMLElement>(".tiles")!;
evidence.forEach(({ model, value }) => {
  const node = document.createElement("div");
  node.className = value ? "tile" : "tile empty";
  node.innerHTML = value ? `<strong>${value}</strong>` : "<u></u><em>Not reported</em>";
  node.append(model);
  grid.append(node);
});
const setLines = (id: string) => {
  const node = el(id);
  node.innerHTML = "<span></span><span></span>";
  return [...node.children] as HTMLElement[];
};
const blankLines = setLines("#blank-words");
const endLines = setLines("#end-words");
/** Two lines, typed as the voice says them. */
const speak = (lines: HTMLElement[], t: number, texts: [string, number, number][]) =>
  texts.forEach(([text, start, long], i) => {
    const next = texts[i + 1];
    const mine = t >= start && (!next || t < next[1]);
    type(lines[i], text, part(t, start, long), mine && (t < start + long || blink(t - start - long)));
  });

function drawBlank(t: number) {
  const leave = part(t, CUT.end - 0.3, 0.28);
  blank.hidden = t < CUT.blank - 0.1 || leave >= 1;
  if (blank.hidden) return;
  blank.querySelector<HTMLElement>(".label")!.style.opacity = (part(t, CUT.blank + 0.1, 0.2) * (1 - leave)).toFixed(3);
  const side = wide ? 202 : 230;
  const step = wide ? 218 : 246;
  [...grid.children].forEach((child, i) => {
    const node = child as HTMLElement;
    const empty = node.classList.contains("empty");
    const lit = part(t, empty ? at.blank + 0.75 : CUT.blank - 0.03 + i * 0.15, 0.3);
    const [x, y] = wide ? [i, 0] : [i % 2, Math.floor(i / 2)];
    put(node, {
      x: x * step + (empty ? 0 : (side / 2) * inOut(leave)),
      y: y * step + (empty ? 0 : (side / 2) * inOut(leave)),
      scale: (empty ? 1 : 1 - inOut(leave)) * mix(0.94, 1, out(lit)),
      seen: lit > 0 ? (empty ? out(lit) * (1 - leave) : 1) : 0,
    });
    if (!empty) {
      node.style.background = `color-mix(in srgb, var(--ember) ${(lit * 100).toFixed(1)}%, var(--hot))`;
      return;
    }
    // The cursor waits where a number would go, and nothing is typed.
    const [cursor, note] = [node.querySelector("u")!, node.querySelector("em")!];
    const give = at.blank + 2.75;
    cursor.hidden = t >= give || !blink(t - at.blank - 0.75);
    note.style.opacity = part(t, give, 0.15).toFixed(3);
  });
  el("#blank-words").style.opacity = (1 - leave).toFixed(3);
  speak(blankLines, t, [
    ["No score?", at.blank + 0.8, 0.5],
    ["We leave it blank.", at.blank + 1.6, 0.8],
  ]);
}

/* ---- 5. The end ---- */
const end = el("#end");
function drawEnd(t: number) {
  end.hidden = t < CUT.end;
  if (end.hidden) return;
  speak(endLines, t, [
    ["AI model scores", at.end + 0.95, 0.7],
    ["you can check.", at.end + 1.7, 0.75],
  ]);
  const address = end.querySelector<HTMLElement>(".address")!;
  const come = part(t, CUT.last, 0.5);
  address.hidden = come <= 0;
  address.style.opacity = part(come, 0, 0.25).toFixed(3);
  address.style.transform = `translate(-50%, ${((1 - out(come)) * 22).toFixed(2)}px)`;
}

const ground = el("#film > .ground");
function seek(t: number) {
  ground.style.transform = `translate(${(Math.sin(t * 0.21) * 1.4).toFixed(3)}%, ${(Math.cos(t * 0.17) * 1.4).toFixed(3)}%)`;
  drawChat(t);
  drawMark(t);
  drawSite(t);
  drawBlank(t);
  drawEnd(t);
}

/** What the sound track needs to know about the picture. */
const cues = {
  end: CUT.over,
  fps: 60,
  /** While the site is awake its frames depend on the ones before. */
  site: [WAKE, CUT.blank],
  friend: rows.slice(0, 2).map((r) => r.time),
  me: [...rows.slice(2).map((r) => r.time), at.pick + 2.1, CUT.flight + 1.35],
  answer: [at.pick + 4.5, at.source + 1.5, TAP.link + 0.12],
  tap: [TAP.tab, TAP.link],
  whoosh: [CUT.site, CUT.flight + 0.1],
  keys: [
    [CUT.mark + 0.62, 8, 0.055],
    [at.blank + 0.8, 9, 0.055],
    [at.blank + 1.6, 18, 0.044],
    [CUT.end + 0.42, 8, 0.055],
    [at.end + 0.95, 15, 0.047],
    [at.end + 1.7, 14, 0.053],
  ],
};

async function ready() {
  await Promise.all(
    ["400 20px 'IBM Plex Mono'", "700 20px 'IBM Plex Mono'", "600 20px Inter"].map((f) => document.fonts.load(f)),
  );
  // The heights the chat is stacked by, and the place the question grows from.
  chat.style.transform = "translate(-50%, 0)";
  rows.forEach((row) => (row.high = row.node.offsetHeight));
  drawChat(CUT.slam - 0.17);
  const box = rows[3].node.querySelector(".bubble")!.getBoundingClientRect();
  from = { left: box.left, top: box.top, width: box.width, height: box.height };

  frame.src = "/";
  await new Promise((done) => (frame.onload = done));
  const wait = () => new Promise((done) => setTimeout(done, 40));
  while (!page().document.querySelector(".front-board li a")) await wait();
  await page().document.fonts.ready;
  // It opens on another skill, so that the first tap has something to pick.
  find(".front-skills button:nth-child(3)").click();
  while (find(".front-skills button:nth-child(3)").ariaPressed !== "true") await wait();
  for (let i = 0; i < 4; i += 1) await wait();
  const scenes = [...page().document.querySelectorAll<HTMLElement>(".scene")];
  stops = [0, scenes[1].offsetTop + (scenes[1].firstElementChild as HTMLElement).offsetHeight / 2];

  const brand = boxOf(".front-brand svg");
  const table = boxOf(".front-board");
  const tab = boxOf(".front-skills button");
  tabAt = { x: (tab.left + tab.right) / 2, y: (tab.top + tab.bottom) / 2 };
  const near = brand.width / signs.first.size;
  page().scrollTo({ top: stops[1], behavior: "instant" });
  const tile = boxOf(".trace-tile");
  const go = boxOf(".trace-go a");
  const facts = boxOf(".trace-facts");
  const title = boxOf(".scene-trace h2");
  page().scrollTo({ top: 0, behavior: "instant" });
  const middle = (a: number, b: number) => (a + b) / 2;
  views = {
    brand: {
      x: brand.left + brand.width / 2 + (W / 2 - markAt.x - signs.first.size / 2) * near,
      y: brand.top + brand.height / 2 + (H / 2 - markAt.y - signs.first.size / 2) * near,
      w: W * near,
    },
    board: wide
      ? { w: table.width / 0.57, x: table.right + table.width * 0.06 - table.width / 1.14, y: middle(table.top, table.bottom) }
      : { w: table.width + 40, x: middle(table.left, table.right), y: middle(table.top, table.bottom) + 4 },
    trace: wide
      ? { w: facts.right - tile.left + 96, x: middle(tile.left, facts.right), y: title.top - 22 + ((facts.right - tile.left + 96) * H) / W / 2 }
      : { w: facts.width + 40, x: middle(facts.left, facts.right), y: middle(tile.top, go.bottom) },
  };
}

declare global {
  interface Window {
    film: typeof cues;
    filmReady: Promise<void>;
    seek: typeof seek;
  }
}
window.film = cues;
window.seek = seek;
window.filmReady = ready();
