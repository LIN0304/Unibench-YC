/*
 * The footage of the intro film: the real site, used by a hand. Every take
 * says what the hand does and when, in seconds of the film, so a tap lands on
 * its word. The site's clock is held and moved on by exactly one frame for
 * every picture, so a slow machine films as smoothly as a fast one.
 *
 * `scripts/build-intro.mjs` shoots them; `film.ts` puts them on a screen and
 * draws the hand over them from the places noted here.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FPS = 60;
export const SCREENS = {
  tall: { width: 390, height: 844, sharp: 3, phone: true },
  wide: { width: 1180, height: 738, sharp: 2, phone: false },
};

/** Where a chapter of the home page rests, by its place on the page. */
const rest = (page, chapter, share = 0.62) =>
  page.evaluate(
    ([k, s]) => {
      const box = document.querySelectorAll("section")[k];
      const top = box.getBoundingClientRect().top + scrollY;
      return top + s * Math.max(0, box.offsetHeight - innerHeight);
    },
    [chapter, share],
  );
const middle = async (thing) => {
  const { x, y, width, height } = await thing.boundingBox();
  return [x + width / 2, y + height / 2];
};
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();

/**
 * `from` and `to` are seconds of the film; `warm` lets the page settle first.
 * `play` gives the scroll as [second, place] stops and the hand's deeds.
 */
export const TAKES = {
  // Every model in one picture; another test, another picture; then by price.
  pick: {
    url: "/",
    warm: 0,
    async play(page) {
      const price = await rest(page, 1);
      return {
        scroll: [
          [20.25, 0],
          [21.95, price],
        ],
        deeds: [
          { at: 18.5, tap: button(page, "Coding") },
          { at: 19.15, tap: button(page, "Science") },
          { at: 20.2, swipe: 0.75 },
        ],
      };
    },
  },
  // The last three months, and as far back as the hand pulls.
  range: {
    url: "/dashboard?view=space",
    warm: 5,
    async play(page) {
      const from = page.getByRole("slider").first();
      const [x, y] = await middle(from);
      const track = await from.evaluate((el) => {
        const { left, width } = el.parentElement.getBoundingClientRect();
        return [left, width];
      });
      return {
        scroll: [],
        deeds: [{ at: 26.9, until: 28.9, drag: [x, y, track[0] - 8, y] }],
      };
    },
    // The first day the page's own handle names, picture by picture.
    note: (page) =>
      page
        .getByRole("slider")
        .first()
        .evaluate((el) => Number(el.getAttribute("aria-valuenow"))),
    spots: { bar: '[role="slider"]' },
  },
  // Who tested it.
  proof: {
    url: "/",
    warm: 2,
    start: (page) => rest(page, 2),
    async play(page) {
      return {
        scroll: [],
        deeds: [
          { at: 32.95, tap: page.locator(".front-number") },
          {
            at: 34.3,
            tap: page.getByRole("link", { name: "Open the source" }),
            only: true,
          },
        ],
      };
    },
    spots: {
      number: ".front-number",
      facts: ".front-facts",
      tester: ".front-facts > div:last-child",
    },
  },
};

/** Holds the page's clocks; `__tick(ms)` moves them all on together. */
function hold() {
  const raf = window.requestAnimationFrame.bind(window);
  const born = Date.now();
  const frames = new Map();
  const timers = new Map();
  const moving = new Map();
  let now = 0;
  let id = 0;
  performance.now = () => now;
  Date.now = () => born + now;
  window.requestAnimationFrame = (f) => (frames.set(++id, f), id);
  window.cancelAnimationFrame = (i) => frames.delete(i);
  const later =
    (again) =>
    (f, wait = 0, ...args) => {
      const every = Math.max(again ? 4 : 0, Number(wait) || 0);
      timers.set(++id, { at: now + every, every: again && every, f, args });
      return id;
    };
  window.setTimeout = later(false);
  window.setInterval = later(true);
  window.clearTimeout = window.clearInterval = (i) => timers.delete(i);
  window.__breath = () => new Promise((done) => raf(() => raf(done)));
  window.__tick = (ms) => {
    now += ms;
    for (const [i, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > now || !timers.has(i)) continue;
      if (timer.every) timer.at += timer.every;
      else timers.delete(i);
      if (typeof timer.f === "function") timer.f(...timer.args);
    }
    const due = [...frames.values()];
    frames.clear();
    for (const f of due) f(now);
    for (const a of document.getAnimations()) {
      if (a.timeline !== document.timeline) continue;
      if (!moving.has(a)) {
        a.pause();
        moving.set(a, 0);
      } else moving.set(a, moving.get(a) + ms);
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (moving.get(a) >= end) {
        moving.delete(a);
        a.finish();
      } else a.currentTime = moving.get(a);
    }
  };
}

const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

/** Films one take of one screen into `folder`: 00000.jpg …, and hand.json. */
export async function shoot({ browser, site, shape, name, from, to, folder }) {
  mkdirSync(folder, { recursive: true });
  const screen = SCREENS[shape];
  const take = TAKES[name];
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height },
    deviceScaleFactor: screen.sharp,
    isMobile: screen.phone,
    hasTouch: screen.phone,
  });
  const page = await context.newPage();
  await page.addInitScript(hold);
  await page.goto(site + take.url);
  // Some pages draw nothing until time passes; the film starts at a picture.
  for (let i = 0; !(await page.locator("canvas").count()); i += 1) {
    if (i > 600) throw new Error(`${take.url} never drew its picture`);
    await page.evaluate(() => (__tick(1000 / 60), __breath()));
  }
  await page.evaluate(() => document.fonts.ready.then(() => __breath()));
  const run = async (seconds) => {
    for (let i = 0; i < seconds * FPS; i += 1)
      await page.evaluate(() => (__tick(1000 / 60), __breath()));
  };
  if (take.start) {
    const y = await take.start(page);
    for (let i = 1; i <= 20; i += 1) {
      await page.evaluate((at) => scrollTo(0, at), (y * i) / 20);
      await run(0.1);
    }
  }
  await run(take.warm);
  const { scroll, deeds } = await take.play(page);
  const hand = [];
  for (const deed of deeds) {
    if (deed.tap) deed.place = await middle(deed.tap);
    const { at, until, place, drag, swipe } = deed;
    hand.push({ at, until, place, drag, swipe });
  }
  const cdp = await context.newCDPSession(page);
  const total = Math.round((to - from) * FPS);
  const notes = [];
  for (let i = 0; i < total; i += 1) {
    const t = from + i / FPS;
    for (const deed of deeds) {
      if (deed.tap && !deed.done && t >= deed.at) {
        deed.done = true;
        if (!deed.only) await deed.tap.dispatchEvent("click");
      }
      if (deed.drag && t >= deed.at && !deed.done) {
        const [x0, y0, x1, y1] = deed.drag;
        const s = Math.min(1, (t - deed.at) / (deed.until - deed.at));
        if (!deed.held) {
          await page.mouse.move(x0, y0);
          await page.mouse.down();
          deed.held = true;
        }
        await page.mouse.move(x0 + (x1 - x0) * ease(s), y0 + (y1 - y0) * s);
        if (s === 1) {
          await page.mouse.up();
          deed.done = true;
        }
      }
    }
    const next = scroll.findIndex(([at]) => at > t);
    let y = null;
    if (scroll.length) {
      if (next === 0) y = scroll[0][1];
      else if (next < 0) y = scroll.at(-1)[1];
      else {
        const [[a, p], [b, q]] = [scroll[next - 1], scroll[next]];
        y = p + (q - p) * ease((t - a) / (b - a));
      }
    }
    const top = await page.evaluate(
      async ([at, ms]) => {
        if (at !== null) scrollTo(0, at);
        await __breath();
        __tick(ms);
        await __breath();
        return scrollY;
      },
      [y, 1000 / FPS],
    );
    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 92,
      optimizeForSpeed: true,
      clip: {
        x: 0,
        y: top,
        width: screen.width,
        height: screen.height,
        scale: screen.sharp,
      },
    });
    writeFileSync(
      join(folder, `${String(i).padStart(5, "0")}.jpg`),
      Buffer.from(data, "base64"),
    );
    if (take.note) notes.push(await take.note(page));
  }
  const spots = {};
  for (const [spot, place] of Object.entries(take.spots ?? {})) {
    const { x, y, width, height } = await page
      .locator(place)
      .first()
      .boundingBox();
    spots[spot] = [x, y, width, height];
  }
  writeFileSync(
    join(folder, "hand.json"),
    JSON.stringify({ from, to, hand, notes, spots }),
  );
  await context.close();
  return total;
}
