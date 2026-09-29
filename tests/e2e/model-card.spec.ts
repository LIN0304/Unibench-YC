import { readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import type { ReleaseRegistry } from "../../src/lib/frontierLab";
import {
  fixtureModels,
  fixtureObservations,
  fixtureSources,
} from "../score-fixture";

// Model Cards (docs/DESIGN.md, "Model Cards"): one page per identity at
// /dashboard?view=model&model=<id>. These checks read the committed data
// independently of the app, then hold every card to the same contract:
// its own name and counts, missing values kept as words, nothing drawn
// over text, no page-level sideways scroll, a keyboard path through the
// inspector, and a still, complete page under reduced motion.

const registry: ReleaseRegistry = JSON.parse(
  readFileSync(
    new URL("../../data/frontier/registry.json", import.meta.url),
    "utf8",
  ),
);
const pricing: { models: { modelId: string }[] } = JSON.parse(
  readFileSync(
    new URL("../../data/pricing/models.json", import.meta.url),
    "utf8",
  ),
);
const priced = new Set(pricing.models.map((entry) => entry.modelId));
/** Each benchmark's unit and direction, read from the committed bundles. */
const benchmarks = new Map(
  readdirSync(new URL("../../data/scores/", import.meta.url))
    .filter((name) => name.endsWith(".json"))
    .flatMap(
      (name) =>
        (
          JSON.parse(
            readFileSync(
              new URL(`../../data/scores/${name}`, import.meta.url),
              "utf8",
            ),
          ) as {
            benchmarks: { id: string; unit: string; direction: string }[];
          }
        ).benchmarks,
    )
    .map((benchmark) => [benchmark.id, benchmark]),
);
const finite = (value: number | null): value is number =>
  value !== null && Number.isFinite(value);

type Identity = {
  id: string;
  name: string;
  registryOnly: boolean;
  cells: number;
  numeric: number;
};
const countsFor = (id: string) => {
  const rows = fixtureObservations.filter((o) => o.modelId === id);
  return {
    cells: rows.length,
    numeric: rows.filter((o) => o.value !== null && Number.isFinite(o.value))
      .length,
  };
};
/** 75 score identities plus the releases the registry lists without one. */
const identities: Identity[] = [
  ...fixtureModels.map((m) => ({
    id: m.id,
    name: m.name,
    registryOnly: false,
    ...countsFor(m.id),
  })),
  ...registry.models
    .filter((release) => !release.scoreModelIds.length)
    .map((release) => ({
      id: release.id,
      name: release.name,
      registryOnly: true,
      cells: 0,
      numeric: 0,
    })),
];
const byId = new Map(identities.map((identity) => [identity.id, identity]));
const nameOf = (id: string) => byId.get(id)!.name;

/** The card's one date format, over a run of days: "2–3 Sep 2026". */
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
function dayRangeLabel(first: string, last: string) {
  const part = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return { d, m: MONTHS[m - 1], y };
  };
  const a = part(first);
  const b = part(last);
  if (first === last) return `${a.d} ${a.m} ${a.y}`;
  if (a.y !== b.y) return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`;
  return `${a.d}–${b.d} ${a.m} ${a.y}`;
}
/** "[3]" or "[3–6]": report numbers, as a compact ruler writes them. */
const refsLabel = (numbers: number[]) => {
  const low = Math.min(...numbers);
  const high = Math.max(...numbers);
  return low === high ? `[${low}]` : `[${low}–${high}]`;
};
/**
 * The ruler ticks a card's dateline must draw, from the committed data:
 * one per publication day of its dated reports, carrying the report
 * numbers [n] of that day (reports are numbered in date order).
 */
function datedTicks(id: string) {
  const mine = new Set(
    fixtureObservations.filter((o) => o.modelId === id).map((o) => o.sourceId),
  );
  const dated = fixtureSources
    .filter((source) => mine.has(source.id) && source.publishedAt)
    .map((source) => source.publishedAt!.slice(0, 10))
    .sort();
  return [...new Set(dated)].map((date) => ({
    date,
    numbers: dated.flatMap((d, i) => (d === date ? [i + 1] : [])),
  }));
}

/** One of each density, a harness, a registry-only release and a long name. */
const representative = [
  "gpt-5-6-sol",
  "deepseek-v4-1-flash",
  "deepseek-v4-1-flash-harness-codex",
  "hy4-preview",
  "qwen3-8-flash",
  "gemini-3-8-live",
  "claude-mythos-fable-5-1-fewer-safeguards",
];
const widths = [320, 390, 768, 1024, 1440, 1920];

/**
 * A card is a large page: under a loaded machine its first render can take
 * several seconds, so arrival checks wait longer than a plain assertion.
 */
const arrival = { timeout: 20_000 };

const cardUrl = (id: string, extra = "") =>
  `/dashboard?view=model&model=${encodeURIComponent(id)}${extra}`;

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Opens a card and waits until it has measured its own layout. */
async function openCard(page: Page, id: string) {
  await page.goto(cardUrl(id));
  await expect(page.locator("article.mc")).toHaveAttribute(
    "data-layout",
    /^(rail|side|bottom)$/,
    arrival,
  );
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/**
 * Scrolls to the bottom the way a reader does, a screen at a time, so
 * anything waiting to arrive arrives. Returns how far the page ever grew
 * past the viewport sideways, during the scroll and once settled at the
 * bottom.
 */
function scrollToBottom(page: Page) {
  return page.evaluate(async () => {
    const frame = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    const overflow = () =>
      document.documentElement.scrollWidth - window.innerWidth;
    let during = overflow();
    for (
      let y = 0;
      y < document.documentElement.scrollHeight;
      y += Math.round(window.innerHeight * 0.8)
    ) {
      window.scrollTo(0, y);
      await frame();
      during = Math.max(during, overflow());
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await frame();
    during = Math.max(during, overflow());
    // Let arrivals finish (bounded), then read the settled page.
    await Promise.race([
      Promise.all(
        document.getAnimations().map((a) => a.finished.catch(() => null)),
      ),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]);
    await frame();
    return { during, atBottom: overflow() };
  });
}

/**
 * Law 1 at every width. The page clips sideways overflow (`.main-content`
 * is `overflow-x: clip`, SPEC §4.3), so `scrollWidth` alone cannot see a
 * card block that runs off the side: the page stays narrow and the block
 * is cut. So every visible line of text in the card, and every visible box
 * (bars, marks, rules, tables, lists), must also lie inside the viewport
 * and inside each ancestor that clips it sideways. Anything in a pane that
 * scrolls sideways (a wide table, the rail) is judged by that pane's own
 * box, since the reader can scroll it into view. One box is exempt: the
 * dateline's top axis, which SPEC §7.1 draws on to the bleed edge, where
 * the card cuts it by design.
 */
function cutSideways(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector(".mc");
    if (!root) return ["no .mc"];
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${[...el.classList]
        .map((c) => `.${c}`)
        .join("")}`;
    const viewport = document.documentElement.clientWidth;
    const problems: string[] = [];
    const shown = (el: Element) => {
      if (el.closest(".sr-only")) return false;
      const closed = el.closest("details:not([open])");
      if (
        closed &&
        el !== closed &&
        el.closest("summary")?.parentElement !== closed
      )
        return false;
      return getComputedStyle(el).visibility === "visible";
    };
    /** Where `span` (a horizontal extent drawn inside `from`) is cut, if it is. */
    const judge = (
      from: Element | null,
      span: { left: number; right: number },
    ) => {
      let subject = span;
      let problem: string | null = null;
      for (
        let a = from;
        a && a !== document.documentElement;
        a = a.parentElement
      ) {
        const s = getComputedStyle(a);
        const box = a.getBoundingClientRect();
        if (
          s.opacity === "0" ||
          ((box.width <= 1 || box.height <= 1) && s.overflow !== "visible")
        )
          return { hidden: true, subject, problem: null };
        if (/auto|scroll/.test(s.overflowX)) {
          subject = { left: box.left, right: box.right };
          continue;
        }
        if (
          !problem &&
          /hidden|clip/.test(s.overflowX) &&
          (subject.left < box.left - 1 || subject.right > box.right + 1)
        )
          problem = `cut by ${describe(a)} (${Math.round(box.left)}–${Math.round(box.right)})`;
      }
      if (!problem && (subject.left < -1 || subject.right > viewport + 1))
        problem = `outside the ${viewport}px viewport`;
      return { hidden: false, subject, problem };
    };
    const report = (what: string, verdict: ReturnType<typeof judge>) => {
      if (!verdict.hidden && verdict.problem)
        problems.push(
          `${what} at ${Math.round(verdict.subject.left)}–${Math.round(verdict.subject.right)}: ${verdict.problem}`,
        );
    };

    // Every line of visible text, judged from its own element up.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!n.textContent?.trim() || !parent || !shown(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter(
        (r) => r.width >= 1 && r.height >= 1,
      );
      if (!rects.length) continue;
      report(
        `${JSON.stringify(n.textContent.trim().slice(0, 40))} in ${describe(parent)}`,
        judge(parent, {
          left: Math.min(...rects.map((r) => r.left)),
          right: Math.max(...rects.map((r) => r.right)),
        }),
      );
    }
    // Every visible box, judged from its parent up.
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (el.matches(".mc-dl-axis") || !shown(el)) continue;
      if (getComputedStyle(el).opacity === "0") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      report(describe(el), judge(el.parentElement, rect));
    }
    return problems;
  });
}

/**
 * The overlap audit (SPEC §13.2.3). Every visible text node in the card is
 * hit-tested at the centre of its first line box: the element found there
 * must be the text's own element, something inside it, or (for a label
 * inside a link or button) the same control. The page is scrolled half a
 * screen at a time, and scrollable panes (the rail) through their own
 * height, so each node is tested clear of the top bar; a node that is
 * clear at any tested position is not covered. Text pushed outside the
 * viewport or cut by a clipping ancestor is reported too (Law 1). The card
 * is walked again at every position, so text that only appears while
 * scrolling (a stuck plate's label) is audited as well, and a node skipped
 * while hidden is tested once it shows.
 *
 * The card sets `pointer-events: none` on its ruler tick labels, scale-head
 * words, splice marks and stuck labels, and SPEC §0.1 #26 puts ruler labels
 * inside the audit. So the element that holds such text is made
 * hit-testable for the length of the audit; only layers with no text of
 * their own (the dateline's line drawing, decorative marks) stay
 * transparent, which is what the spec's pointer-events skip is for.
 */
function overlapAudit(page: Page) {
  return page.evaluate(async () => {
    const frame = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    const root = document.querySelector(".mc");
    if (!root)
      return {
        texts: 0,
        tested: 0,
        madeHitTestable: 0,
        covered: ["no .mc"],
        untested: [],
      };
    const describe = (el: Element | null) =>
      el
        ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${[
            ...el.classList,
          ]
            .map((c) => `.${c}`)
            .join("")}`
        : "nothing";
    const controlOf = (el: Element) =>
      el.closest("a, button, summary, label, [role=button], [role=link]");

    // Every text node the card has shown. Text-bearing elements under
    // pointer-events: none take part in hit testing until the audit ends;
    // their previous inline value then returns.
    const seen = new Set<Text>();
    const forced = new Set<Element>();
    const restore: (() => void)[] = [];
    const collect = () => {
      const current: Text[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode())
        if (n.textContent?.trim() && n.parentElement) current.push(n as Text);
      for (const node of current) {
        seen.add(node);
        const parent = node.parentElement!;
        if (forced.has(parent)) continue;
        forced.add(parent);
        if (getComputedStyle(parent).pointerEvents !== "none") continue;
        const style = (parent as HTMLElement | SVGElement).style;
        const value = style.getPropertyValue("pointer-events");
        const priority = style.getPropertyPriority("pointer-events");
        style.setProperty("pointer-events", "auto", "important");
        restore.push(() =>
          value
            ? style.setProperty("pointer-events", value, priority)
            : style.removeProperty("pointer-events"),
        );
      }
      return current;
    };

    // A node's best verdict: clear at some position beats covered, and
    // covered beats skipped (hidden, collapsed) at another.
    type Verdict = { ok: boolean; skipped?: boolean; note: string };
    const verdicts = new Map<Text, Verdict>();
    const skip = (node: Text, why: string) => {
      if (!verdicts.has(node))
        verdicts.set(node, {
          ok: true,
          skipped: true,
          note: `skipped: ${why}`,
        });
    };
    const firstRect = (node: Text) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getClientRects()[0];
      return rect && rect.width >= 1 && rect.height >= 1 ? rect : null;
    };
    const contains = (box: DOMRect, x: number, y: number) =>
      x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    const topbar = document.querySelector(".topbar");
    const top = () =>
      topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
    const scrollers = new Set<Element>();

    const testAll = () => {
      const minY = top();
      for (const node of collect()) {
        const settled = verdicts.get(node);
        if (settled?.ok && !settled.skipped) continue;
        const parent = node.parentElement!;
        const style = getComputedStyle(parent);
        if (style.visibility !== "visible") {
          skip(node, "not visible");
          continue;
        }
        if (parent.closest(".sr-only")) {
          skip(node, "screen-reader only");
          continue;
        }
        const closed = parent.closest("details:not([open])");
        if (closed && parent.closest("summary")?.parentElement !== closed) {
          skip(node, "inside a closed disclosure");
          continue;
        }
        const rect = firstRect(node);
        if (!rect) continue;
        let hidden = false;
        let scroller: Element | null = null;
        let clipper: Element | null = null;
        for (
          let a: Element | null = parent;
          a && a !== document.documentElement;
          a = a.parentElement
        ) {
          const s = getComputedStyle(a);
          if (s.opacity === "0") {
            hidden = true;
            break;
          }
          const box = a.getBoundingClientRect();
          if ((box.width <= 1 || box.height <= 1) && s.overflow !== "visible") {
            hidden = true;
            break;
          }
          const overflow = `${s.overflowX} ${s.overflowY}`;
          if (!scroller && /auto|scroll/.test(overflow)) scroller = a;
          else if (!clipper && a !== parent && /hidden|clip/.test(overflow))
            clipper = a;
        }
        if (hidden) {
          skip(node, "transparent or collapsed");
          continue;
        }
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (y < minY + 2 || y > window.innerHeight - 2) continue;
        if (scroller) {
          scrollers.add(scroller);
          if (!contains(scroller.getBoundingClientRect(), x, y)) continue;
        }
        let note: string;
        if (x < 0 || x > document.documentElement.clientWidth)
          note = "outside the viewport";
        else if (clipper && !contains(clipper.getBoundingClientRect(), x, y))
          note = `cut by ${describe(clipper)}`;
        else {
          const hit = document.elementFromPoint(x, y);
          if (!hit) note = "nothing at its centre";
          else if (hit === parent || parent.contains(hit)) note = "ok";
          else if (
            hit.contains(parent) &&
            controlOf(parent) &&
            controlOf(parent) === controlOf(hit)
          )
            note = "ok";
          else note = `covered by ${describe(hit)}`;
        }
        verdicts.set(node, {
          ok: note === "ok",
          note: `${JSON.stringify(node.textContent!.trim().slice(0, 40))} in ${describe(parent)} at ${Math.round(x)},${Math.round(y + window.scrollY)}: ${note}`,
        });
      }
    };

    const maxScroll = () =>
      document.documentElement.scrollHeight - window.innerHeight;
    const step = Math.max(120, Math.floor((window.innerHeight - top()) / 2));
    try {
      for (let y = 0; ; y = Math.min(maxScroll(), y + step)) {
        window.scrollTo(0, y);
        await frame();
        testAll();
        if (y >= maxScroll()) break;
      }
      // Panes that scroll on their own (the rail): walk each through its
      // height while it is on screen.
      for (const pane of scrollers) {
        if (pane === document.scrollingElement) continue;
        pane.scrollIntoView({ block: "nearest" });
        const paneStep = Math.max(80, Math.floor(pane.clientHeight / 2));
        for (let y = 0; ; y = Math.min(pane.scrollHeight, y + paneStep)) {
          pane.scrollTop = y;
          await frame();
          testAll();
          if (y >= pane.scrollHeight - pane.clientHeight) break;
        }
        pane.scrollTop = 0;
      }
    } finally {
      for (const undo of restore) undo();
    }
    const all = [...verdicts.values()];
    return {
      texts: seen.size,
      tested: all.filter((v) => !v.skipped).length,
      madeHitTestable: restore.length,
      covered: all.filter((v) => !v.ok).map((v) => v.note),
      // Text still on the card with a box that no position could test.
      untested: [...seen]
        .filter((n) => n.isConnected && !verdicts.has(n) && firstRect(n))
        .map(
          (n) =>
            `${JSON.stringify(n.textContent!.trim().slice(0, 40))} in ${describe(n.parentElement)}`,
        ),
    };
  });
}

/** Records every direction the app gives a view transition. */
async function recordTravel(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as Window & { travel?: string[] }).travel = seen;
    new MutationObserver(() => {
      const vt = document.documentElement.dataset.vt;
      if (vt) seen.push(vt);
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-vt"],
    });
  });
  return {
    supported: await page.evaluate(
      () =>
        "startViewTransition" in document &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches &&
        document.documentElement.dataset.motion !== "reduced",
    ),
    read: () =>
      page.evaluate(() => [
        ...((window as Window & { travel?: string[] }).travel ?? []),
      ]),
    reset: () =>
      page.evaluate(() => {
        (window as Window & { travel?: string[] }).travel!.length = 0;
      }),
  };
}

test("the snapshot has a card route for 75 score identities and 6 registry-only releases", () => {
  expect(identities.filter((i) => !i.registryOnly)).toHaveLength(75);
  expect(identities.filter((i) => i.registryOnly)).toHaveLength(6);
  expect(new Set(identities.map((i) => i.id)).size).toBe(81);
  expect(new Set(identities.map((i) => i.name)).size).toBe(81);
  for (const id of representative) expect(byId.has(id), id).toBe(true);
});

test.describe("every card route", () => {
  test.describe.configure({ mode: "parallel" });
  for (const identity of identities) {
    test(`the ${identity.name} card opens on its own name, title and counts`, async ({
      page,
    }) => {
      // SPEC §13.2 budgets 30s per route; the large instrument cards need
      // more than that on a loaded machine, and a hang still fails here.
      test.setTimeout(60_000);
      const errors = collectErrors(page);
      await openCard(page, identity.id);
      const card = page.locator("article.mc");
      const cover = card.locator(".mc-cover");
      // The name is lossless: base, then any configuration after it.
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        identity.name,
      );
      await expect(page).toHaveTitle(
        `${identity.name} — Model card — UniBench`,
      );
      await expect(card).toHaveAttribute("data-model-card", identity.id);
      await expect(card).toHaveAttribute(
        "data-route",
        identity.registryOnly ? "registry-only" : "identity",
      );

      // The count of numeric results is a figure only from 10 up, and it
      // is this identity's own count.
      const numeral = cover.locator(".mc-numeral");
      if (identity.numeric >= 10) {
        await expect(numeral).toHaveCount(1);
        await expect(numeral).toHaveAttribute("data-count", "settled");
        await expect(numeral.locator('[aria-hidden="true"]')).toHaveText(
          identity.numeric.toLocaleString("en"),
        );
        await expect(numeral.locator(".sr-only")).toHaveText(
          identity.numeric.toLocaleString("en"),
        );
      } else await expect(numeral).toHaveCount(0);

      // Zero states are words, never a "0".
      if (identity.registryOnly) {
        // A release plate, never chapters, a coverage map or a numeral.
        await expect(cover).toContainText("Registry only");
        await expect(card.locator("#mc-results, .mc-rows")).toHaveCount(0);
        await expect(card.locator(".mc-coverage")).toHaveCount(0);
      } else if (identity.cells === 0)
        await expect(cover).toContainText("No imported results");
      else if (identity.numeric === 0)
        await expect(cover).toContainText("No numeric results");
      else {
        await expect(cover).not.toContainText("No numeric results");
        await expect(cover).not.toContainText("No imported results");
      }
      const rate = card.locator(".mc-rate");
      await expect(rate).toHaveCount(1);
      if (priced.has(identity.id))
        await expect(rate).not.toContainText("Not in the pricing ledger");
      else await expect(rate).toContainText("Not in the pricing ledger");

      const loneZeros = await card.evaluate((article) =>
        [
          ...article.querySelectorAll(
            ".mc-cover *, [data-count], .mc-numeral, .mc-words-figure",
          ),
        ]
          .filter((el) => {
            const own = [...el.childNodes]
              .filter((n) => n.nodeType === Node.TEXT_NODE)
              .map((n) => n.textContent)
              .join("")
              .trim();
            const counted = el.matches("[data-count], .mc-numeral");
            const text = counted ? el.textContent!.trim() : own;
            const rect = el.getBoundingClientRect();
            return (
              /^0+$/.test(text) &&
              rect.width > 0 &&
              (counted || parseFloat(getComputedStyle(el).fontSize) >= 24)
            );
          })
          .map((el) => el.outerHTML.slice(0, 120)),
      );
      expect(loneZeros, "a display-size glyph-only 0").toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test("an unknown id says so and substitutes no other model", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto(cardUrl("nope"));
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText(
    /No model with the id “nope” is in this snapshot\. No other model was substituted\./,
  );
  await expect(
    alert.getByRole("link", { name: /Browse Model scores/ }),
  ).toHaveAttribute("href", "/dashboard?view=models");
  await expect(page).toHaveTitle("Model not found — UniBench");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Model not found",
  );
  // Nothing from any real card is shown under the unknown id.
  await expect(
    page.locator(".mc-numeral, .mc-row, .mc-figure, .mc-rate"),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/view=model&model=nope/);
  expect(errors).toEqual([]);
});

test.describe("every width, with motion on and off", () => {
  test.describe.configure({ mode: "parallel" });
  for (const id of representative)
    for (const width of widths)
      test(`the ${nameOf(id)} card has no sideways scroll at ${width}px`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        const errors = collectErrors(page);
        await page.setViewportSize({ width, height: 900 });
        for (const motion of ["reduce", "no-preference"] as const) {
          await page.emulateMedia({ reducedMotion: motion });
          await openCard(page, id);
          const { during, atBottom } = await scrollToBottom(page);
          expect(
            atBottom,
            `motion ${motion}: overflow at the bottom`,
          ).toBeLessThanOrEqual(1);
          expect(
            during,
            `motion ${motion}: overflow while scrolling`,
          ).toBeLessThanOrEqual(1);
          // The page clips sideways, so also hold the card's text and
          // boxes to the view.
          expect(
            await cutSideways(page),
            `motion ${motion}: cut or pushed off the side`,
          ).toEqual([]);
          // The poster name and the numeral stay whole inside the viewport.
          const bounds = await page.evaluate(() => {
            const box = (el: Element | null) => {
              if (!el) return null;
              const range = document.createRange();
              range.selectNodeContents(el);
              const rect = range.getBoundingClientRect();
              return { left: rect.left, right: rect.right };
            };
            return {
              viewport: document.documentElement.clientWidth,
              title: box(document.querySelector(".mc-title")),
              numeral: box(document.querySelector(".mc-numeral")),
            };
          });
          for (const [what, rect] of [
            ["name", bounds.title],
            ["numeral", bounds.numeral],
          ] as const) {
            if (!rect) {
              expect(what, "the card has a name").not.toBe("name");
              continue;
            }
            expect(
              rect.left,
              `motion ${motion}: ${what} left`,
            ).toBeGreaterThanOrEqual(-1);
            expect(
              rect.right,
              `motion ${motion}: ${what} right`,
            ).toBeLessThanOrEqual(bounds.viewport + 1);
          }
        }
        expect(errors).toEqual([]);
      });
});

test.describe("nothing covers the card's text", () => {
  test.describe.configure({ mode: "parallel" });
  for (const id of representative)
    for (const width of [390, 1440])
      test(`every text in the ${nameOf(id)} card is uncovered at ${width}px`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width, height: 900 });
        // The settled page: arrival motion changes when things appear,
        // never where they rest.
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openCard(page, id);
        const audit = await overlapAudit(page);
        expect(audit.texts).toBeGreaterThan(0);
        expect(audit.covered).toEqual([]);
        expect(audit.untested).toEqual([]);
      });
});

for (const width of [1440, 390])
  test(`the keyboard opens a result and Escape returns to its row at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openCard(page, "gpt-5-6-sol");
    await expect(page.locator("article.mc")).toHaveAttribute(
      "data-layout",
      width >= 1180 ? "rail" : "bottom",
    );
    const firstRow = page.locator("button.mc-row").first();
    const rowId = (await firstRow.getAttribute("data-observation-id"))!;
    expect(rowId).toBeTruthy();

    // Normal tab order, from the name, reaches the first result row.
    await page.locator("#mc-title").focus();
    let reached = false;
    for (let i = 0; i < 200 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(
        () => document.activeElement?.matches("button.mc-row") ?? false,
      );
    }
    expect(reached, "Tab reaches a result row").toBe(true);
    await expect(firstRow).toBeFocused();
    await expect(firstRow).toHaveAttribute("aria-expanded", "false");

    await page.keyboard.press("Enter");
    await expect(firstRow).toHaveAttribute("aria-expanded", "true");
    await expect(page).toHaveURL(
      new RegExp(`[?&]mcObs=${escapeRegExp(encodeURIComponent(rowId))}(&|$)`),
    );
    await expect(page.locator("#mc-live")).toContainText("Selected:");
    if (width >= 1180) {
      const inspector = page.getByRole("complementary", {
        name: "Selected result",
      });
      await expect(inspector).toBeVisible();
      await expect(page.locator("aside#mc-inspector")).toBeVisible();
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    } else {
      // A bottom sheet: a modal dialog on the viewport's foot, at most
      // 72% of its height.
      const sheet = page.locator("dialog#mc-inspector.mc-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute("data-side", "bottom");
      await expect(sheet).toHaveJSProperty("open", true);
      await expect(page.locator("dialog[open]")).toHaveCount(1);
      await expect
        .poll(async () => {
          const box = (await sheet.boundingBox())!;
          return Math.abs(box.y + box.height - 900);
        })
        .toBeLessThanOrEqual(2);
      const box = (await sheet.boundingBox())!;
      expect(box.height).toBeLessThanOrEqual(900 * 0.72 + 1);
    }

    await page.keyboard.press("Escape");
    await expect(page.locator("#mc-inspector")).toBeHidden();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(firstRow).toBeFocused();
    await expect(firstRow).toHaveAttribute("aria-expanded", "false");
    await expect(page).not.toHaveURL(/mcObs=/);
  });

test("leaving a card by the rail opens Model scores on the same model", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = collectErrors(page);
  await openCard(page, "gpt-5-6-sol");
  const nav = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  const scores = nav.getByRole("button", { name: "Model scores", exact: true });
  // The card sits under Model scores in the rail.
  await expect(scores).toHaveAttribute("aria-current", "true");
  const travel = await recordTravel(page);
  await scores.click();
  await expect(page).toHaveURL(/[?&]view=models(&|$)/);
  await expect(page).toHaveURL(/[?&]model=gpt-5-6-sol(&|$)/);
  await expect(page.locator(".page-title")).toHaveText(
    "Model intelligence",
    arrival,
  );
  await expect(page.locator(".model-focus")).toContainText("GPT-5.6 Sol");
  await expect(
    page.getByRole("dialog", { name: "Score source evidence" }),
  ).toBeHidden();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  if (travel.supported) expect(await travel.read()).toContain("back");
  expect(errors).toEqual([]);
});

test("one card to another is a sideways step, and Back returns to the first", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = collectErrors(page);
  await page.goto("/dashboard?view=models&model=gpt-5-6-sol");
  const focus = page.locator(".model-focus");
  await expect(focus).toContainText("GPT-5.6 Sol");
  const travel = await recordTravel(page);

  // Model scores → card goes deeper.
  await focus.getByRole("link", { name: "GPT-5.6 Sol model card" }).click();
  await expect(page).toHaveURL(/[?&]view=model&model=gpt-5-6-sol(&|$)/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GPT-5.6 Sol",
    arrival,
  );
  if (travel.supported) expect(await travel.read()).toEqual(["forward"]);

  // Card A → card B through the family diagram.
  await travel.reset();
  const family = page.locator("#mc-sec-family");
  await family.scrollIntoViewIfNeeded();
  await family
    .getByRole("link", { name: "GPT-5.6 Sol Ultra model card" })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]model=gpt-5-6-sol-ultra(&|$)/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GPT-5.6 Sol Ultra",
    arrival,
  );
  await expect(page).toHaveTitle("GPT-5.6 Sol Ultra — Model card — UniBench");
  if (travel.supported) expect(await travel.read()).toEqual(["none"]);

  await page.goBack();
  await expect(page).toHaveURL(/[?&]model=gpt-5-6-sol(&|$)/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GPT-5.6 Sol",
    arrival,
  );
  await expect(page).toHaveTitle("GPT-5.6 Sol — Model card — UniBench");
  expect(errors).toEqual([]);
});

test("with the Motion switch on, a card arrives complete and still", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() =>
    localStorage.setItem("unibench-motion", "reduced"),
  );
  await openCard(page, "gpt-5-6-sol");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  const running = () =>
    page.evaluate(() =>
      document.getAnimations().map((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        return `${(animation as CSSAnimation).animationName ?? animation.constructor.name} on ${target?.className ?? "?"}`;
      }),
    );
  expect(await running(), "animations after arrival").toEqual([]);
  // The numeral shows its final count from the first paint.
  await expect(page.locator(".mc-numeral")).toHaveAttribute(
    "data-count",
    "settled",
  );
  await expect(page.locator('.mc-numeral [aria-hidden="true"]')).toHaveText(
    "184",
  );
  const { atBottom } = await scrollToBottom(page);
  expect(atBottom).toBeLessThanOrEqual(1);
  expect(await running(), "animations after scrolling").toEqual([]);
  // Nothing waits to arrive, and every mark is at its final state.
  await expect(page.locator("[data-reveal]")).toHaveCount(0);
  await expect(page.locator(".reveal-pending")).toHaveCount(0);
  const state = await page.evaluate(() => {
    const scaleX = (el: Element) => {
      const t = getComputedStyle(el).transform;
      if (t === "none") return 1;
      const m = t.match(/^matrix\(([^,]+)/);
      return m ? Number(m[1]) : NaN;
    };
    const bars = [...document.querySelectorAll(".mc .ev-bar")];
    return {
      bars: bars.length,
      unfinishedBars: bars
        .filter(
          (bar) =>
            Math.abs(scaleX(bar) - 1) > 0.001 ||
            !["none", "1"].includes(getComputedStyle(bar).scale),
        )
        .map((bar) => bar.className),
      hiddenBlocks: [
        ...document.querySelectorAll(
          ".mc-cover, .mc-title, .mc-band, .mc-kicker, .mc-figures > *, .mc-section, .mc-dateline",
        ),
      ]
        .filter((el) => {
          const s = getComputedStyle(el);
          return (
            s.opacity !== "1" ||
            s.visibility !== "visible" ||
            (s.clipPath !== "none" && el.matches(".mc-title"))
          );
        })
        .map((el) => el.className),
    };
  });
  expect(state.bars).toBeGreaterThan(0);
  expect(state.unfinishedBars).toEqual([]);
  expect(state.hiddenBlocks).toEqual([]);
});

test.describe("truth checks", () => {
  test.describe.configure({ timeout: 60_000 });
  test("Sol's cover splits its values without a number by kind", async ({
    page,
  }) => {
    await openCard(page, "gpt-5-6-sol");
    const caption = page.locator(".mc-numeral-caption");
    await expect(caption).toContainText("of 201 cells");
    await expect(caption).toContainText("17 without a number");
    await expect(caption).toContainText("13 not reported");
    await expect(caption).toContainText("4 plotted without a number");
  });

  test("Sol's GPQA Diamond figure names its tie as =1 of 9", async ({
    page,
  }) => {
    await openCard(page, "gpt-5-6-sol");
    const gpqa = page
      .locator("#mc-glance .mc-figure")
      .filter({ hasText: "GPQA Diamond" });
    await expect(gpqa).toHaveCount(1);
    await expect(gpqa).toContainText("=1 of 9");
    await expect(gpqa).toContainText("94.6%");
    await expect(gpqa).toHaveAccessibleName(/tied, 1 of 9/);
  });

  test("a harness card has no API price of its own and inherits no digits", async ({
    page,
  }) => {
    await openCard(page, "deepseek-v4-1-flash-harness-codex");
    const rate = page.locator(".mc-rate");
    await expect(rate).toContainText("Not a separate API SKU");
    await expect(page.locator(".mc-rate-figure")).toHaveCount(0);
    // The reference identity is a link, never a rate.
    await expect(
      rate.getByRole("link", { name: "DeepSeek V4.1 Flash model card" }),
    ).toBeVisible();
    const reference = pricing.models.find(
      (m) => m.modelId === "deepseek-v4-1-flash",
    ) as unknown as {
      input: number;
      cachedInput: number;
      output: number;
      tiers: { input: number; cachedInput: number; output: number }[];
    };
    const digits = new Set(
      [reference, ...reference.tiers].flatMap((tier) => [
        tier.input,
        tier.cachedInput,
        tier.output,
      ]),
    );
    const text = (await rate.textContent())!;
    for (const value of digits)
      expect(text).not.toMatch(
        new RegExp(`(^|[^\\d.])${escapeRegExp(String(value))}(?![\\d])`),
      );
  });

  test("Inkling-Small's signed AA-Omniscience result ranks 6 of 10 on a zero line", async ({
    page,
  }) => {
    await openCard(page, "inkling-small");
    const row = page.locator(
      'button.mc-row[data-observation-id="inkling-small-aa-omniscience-index-inkling-small-inkling-small"]',
    );
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("data-kind", "signed");
    await expect(row).toContainText("6 of 10");
    await expect(row).toContainText("-9.0");
    await expect(row).toHaveAccessibleName(/6 of 10/);
    await expect(row.locator(".ev-zero-line")).toHaveCount(1);
  });

  test("a Gray Swan row says lower is better", async ({ page }) => {
    await openCard(page, "gpt-5-6-sol");
    const band = page.locator("#mc-band-safety");
    await band.scrollIntoViewIfNeeded();
    const more = band.locator(".mc-more");
    if (await more.count()) await more.click();
    const row = band
      .locator("button.mc-row")
      .filter({ hasText: "Gray Swan IPI attack success rate @15" });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("lower is better");
    await expect(row).toHaveAccessibleName(/lower is better/);
    await expect(row).toContainText("27.0%");
    await expect(row).toContainText("9 of 16");
  });

  test("DeepSeek V4.1 Flash's switcher lists its nine configurations and marks itself", async ({
    page,
  }) => {
    await openCard(page, "deepseek-v4-1-flash");
    const switcher = page.getByRole("navigation", { name: "Configurations" });
    await expect(switcher).toBeVisible();
    await expect(page.locator("nav.mc-switcher a")).toHaveCount(9);
    const current = page.locator('nav.mc-switcher a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAccessibleName(
      /^DeepSeek V4\.1 Flash model card/,
    );
    await expect(current).toHaveAttribute(
      "href",
      "/dashboard?view=model&model=deepseek-v4-1-flash",
    );
  });

  // The joint grammar (SPEC §3.3, B2), expected from the committed data.
  // Each row's scale is worked out by the spec's table: no scale when its
  // report printed fewer than two numbers for that evaluation; otherwise
  // "percent" for % (domain 0 to max(100, …)), "range" for Elo and
  // ratings, "signed" when a number is below zero, "zero" otherwise; with
  // its benchmark's unit and direction. A row without a number of its own
  // shares no scale. Two rows share a scale when kind, unit, direction and
  // domain agree, and the joint follows from that and their reports. The
  // printed key is read only where the spec leaves the domain to nice
  // rounding (same kind, unit and direction over different numbers), and
  // only after it has been held to the data. V4.1 Flash shows every row at
  // once; Sol, once every band is shown in full, adds splices between
  // reports.
  for (const id of ["deepseek-v4-1-flash", "gpt-5-6-sol"])
    test(`${nameOf(id)}'s rows join by scale and report: continuous, splice or break`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openCard(page, id);
      // Every band shows all its rows: nothing waits behind "Show all".
      const more = page.locator("button.mc-more");
      while (await more.count()) {
        const before = await more.count();
        await more.first().click();
        await expect(more).toHaveCount(before - 1);
      }
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll("li.mc-item[data-mc-row]")].map((li) => {
          const button = li.querySelector("button.mc-row") as HTMLElement;
          const previous = li.previousElementSibling;
          return {
            id: button.dataset.observationId!,
            scaleKey: (li as HTMLElement).dataset.scaleKey ?? null,
            kind: button.dataset.kind!,
            state: button.dataset.state!,
            joint: button.dataset.joint!,
            headAbove: previous?.matches("li.mc-dimline")
              ? ((previous as HTMLElement).dataset.scaleKey ?? null)
              : null,
          };
        }),
      );
      expect(rows.length).toBe(countsFor(id).cells);
      const observation = new Map(fixtureObservations.map((o) => [o.id, o]));
      const facts = rows.map((row) => {
        const o = observation.get(row.id);
        expect(o, `${row.id} is an observation of ${id}`).toBeTruthy();
        expect(o!.modelId).toBe(id);
        const benchmark = benchmarks.get(o!.benchmarkId)!;
        const cohort = fixtureObservations
          .filter(
            (x) =>
              x.sourceId === o!.sourceId && x.benchmarkId === o!.benchmarkId,
          )
          .map((x) => x.value)
          .filter(finite);
        const low = Math.min(...cohort);
        const high = Math.max(...cohort);
        const unit = benchmark.unit;
        const kind =
          cohort.length < 2
            ? "none"
            : unit === "%" && low >= 0
              ? "percent"
              : unit === "Elo" || unit === "rating"
                ? "range"
                : low < 0
                  ? "signed"
                  : "zero";
        return {
          o: o!,
          numeric: finite(o!.value),
          scale: {
            kind,
            unit,
            direction: benchmark.direction,
            low,
            high,
            // The spec fixes a domain outright only for percentages.
            domain: kind === "percent" ? `0:${Math.max(100, high)}` : null,
          },
        };
      });

      // The printed scale is the one the data calls for.
      rows.forEach((row, i) => {
        const { numeric, scale } = facts[i];
        expect(row.state === "numeric", `${row.id} state`).toBe(numeric);
        expect(row.kind, `${row.id} kind`).toBe(scale.kind);
        if (scale.kind === "none") {
          expect(row.scaleKey, `${row.id} has no scale`).toBeNull();
          return;
        }
        expect(row.scaleKey, `${row.id} has a scale`).toBeTruthy();
        const parts = row.scaleKey!.split(":");
        expect(parts, `${row.id} key ${row.scaleKey}`).toHaveLength(5);
        const [kind, min, max, unit, direction] = parts;
        expect(kind, `${row.id} kind in its key`).toBe(scale.kind);
        expect(unit, `${row.id} unit`).toBe(scale.unit);
        expect(direction, `${row.id} direction`).toBe(scale.direction);
        const span = scale.high - scale.low;
        const [from, to] = [Number(min), Number(max)];
        if (scale.domain !== null)
          expect(`${from}:${to}`, `${row.id} percent domain`).toBe(
            scale.domain,
          );
        else if (scale.kind === "range") {
          // This report's range, padded by 5% of its span each side.
          expect(from, `${row.id} range min`).toBeLessThanOrEqual(
            scale.low - 0.05 * span + 1e-9,
          );
          expect(to, `${row.id} range max`).toBeGreaterThanOrEqual(
            scale.high + 0.05 * span - 1e-9,
          );
        } else {
          // "zero" starts at zero; "signed" reaches below its lowest number.
          if (scale.kind === "zero")
            expect(from, `${row.id} scale min`).toBe(0);
          else
            expect(from, `${row.id} scale min`).toBeLessThanOrEqual(scale.low);
          expect(to, `${row.id} scale max`).toBeGreaterThanOrEqual(scale.high);
        }
      });

      // Whether two rows share a scale, from the data; nice rounding (the
      // printed keys) decides only what the data leaves open.
      let open = 0;
      const sameScale = (a: number, b: number) => {
        const x = facts[a].scale;
        const y = facts[b].scale;
        if (
          x.kind !== y.kind ||
          x.unit !== y.unit ||
          x.direction !== y.direction
        )
          return false;
        if (x.domain !== null) return x.domain === y.domain;
        if (x.low === y.low && x.high === y.high) return true;
        open++;
        return rows[a].scaleKey === rows[b].scaleKey;
      };
      const scaled = (i: number) =>
        facts[i].numeric && facts[i].scale.kind !== "none";
      rows.forEach((row, i) => {
        const prev = i - 1;
        let expected: string;
        if (i === 0 || !scaled(i) || !scaled(prev)) expected = "break";
        else {
          const shared = sameScale(prev, i);
          // Where the data decides, the printed keys agree with it.
          expect(
            row.scaleKey === rows[prev].scaleKey,
            `${row.id} and ${rows[prev].id} share a scale`,
          ).toBe(shared);
          expected = !shared
            ? "break"
            : facts[i].o.sourceId === facts[prev].o.sourceId
              ? "continuous"
              : "splice";
        }
        expect(
          row.joint,
          `${row.id} after ${rows[prev]?.id ?? "the top"}`,
        ).toBe(expected);
        // A break prints its own scale head above the row.
        if (row.joint === "break" && row.kind !== "none")
          expect(row.headAbove, `${row.id} scale head`).toBe(row.scaleKey);
      });
      test.info().annotations.push({
        type: "joints",
        description: `${rows.length} rows; ${open} pairs decided by nice rounding`,
      });
      expect(rows.some((row) => row.joint === "continuous")).toBe(true);
      if (id === "gpt-5-6-sol")
        expect(rows.some((row) => row.joint === "splice")).toBe(true);
    });

  // The dateline's ruler labels (SPEC §7.1, C1). Ticks are read as drawn
  // and each is matched to the label whose leader brackets it; the label
  // text must then name exactly those ticks (their days, or on a compact
  // ruler their report numbers), labels closer than 56px must have merged,
  // and the text itself, measured glyph by glyph with a Range rather than
  // by the box the layout reserved, must not overprint another label or
  // be crossed by another label's leader. Sol has two reports on 2 Sep, one
  // on 3 Sep and one on 10 Sep; Claude Fable 5 has reports a day apart in
  // August and in September.
  for (const id of ["gpt-5-6-sol", "claude-fable-5"])
    for (const width of widths)
      test(`the ${nameOf(id)} dateline merges close report dates into one label and never overprints at ${width}px`, async ({
        page,
      }) => {
        test.setTimeout(60_000);
        await page.setViewportSize({ width, height: 900 });
        await openCard(page, id);
        const expectedTicks = datedTicks(id);
        const drawn = await page.evaluate(() => {
          const dateline = document.querySelector(
            ".mc-cover .mc-dateline[data-variant='cover']",
          )!;
          const box = (el: Element) => {
            const r = el.getBoundingClientRect();
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
            };
          };
          const textRects = (el: Element) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return [...range.getClientRects()]
              .filter((r) => r.width > 0 && r.height > 0)
              .map((r) => ({
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
              }));
          };
          const label = (el: Element) => ({
            text: el.textContent!,
            textNodes: [...el.childNodes].filter(
              (n) => n.nodeType === Node.TEXT_NODE,
            ).length,
            elements: el.children.length,
            box: box(el),
            ink: textRects(el),
          });
          return {
            viewport: document.documentElement.clientWidth,
            plotWidth: dateline
              .querySelector(".mc-dl-plot")!
              .getBoundingClientRect().width,
            compact: dateline.hasAttribute("data-compact"),
            ticks: [...dateline.querySelectorAll("svg line.mc-dl-tick")]
              .map((tick) => {
                const r = tick.getBoundingClientRect();
                return (r.left + r.right) / 2;
              })
              .sort((a, b) => a - b),
            // Leaders and ruler labels are drawn from the same list, in order.
            leaders: [
              ...dateline.querySelectorAll("svg path.mc-dl-label-leader"),
            ].map(box),
            labels: [
              ...dateline.querySelectorAll(
                ".mc-dl-label:not(.mc-dl-bin-label)",
              ),
            ]
              .filter((el) => el.getClientRects().length)
              .map(label),
            bin: [...dateline.querySelectorAll(".mc-dl-bin-label")]
              .filter((el) => el.getClientRects().length)
              .map(label),
            dateList: [...dateline.querySelectorAll(".mc-dl-dates li")].map(
              (li) => li.textContent!.replace(/\s+/g, " ").trim(),
            ),
          };
        });

        // One tick per publication day, on a ruler named by its labels.
        expect(drawn.ticks).toHaveLength(expectedTicks.length);
        expect(drawn.labels.length).toBeGreaterThan(0);
        expect(drawn.leaders).toHaveLength(drawn.labels.length);
        for (const label of [...drawn.labels, ...drawn.bin]) {
          // A merged label is one text node.
          expect(label.textNodes, `"${label.text}"`).toBe(1);
          expect(label.elements, `"${label.text}"`).toBe(0);
          // One line, inside the viewport, and inside the box the layout
          // reserved for it: the layout keeps boxes apart, so text that
          // spilled out of its box could overprint on another card or width.
          expect(
            label.ink,
            `"${label.text}" is drawn on one line`,
          ).toHaveLength(1);
          const [ink] = label.ink;
          expect(ink.left, `"${label.text}" left`).toBeGreaterThanOrEqual(-1);
          expect(ink.right, `"${label.text}" right`).toBeLessThanOrEqual(
            drawn.viewport + 1,
          );
          expect(
            ink.left,
            `"${label.text}" text starts inside its box`,
          ).toBeGreaterThanOrEqual(label.box.left - 0.5);
          expect(
            ink.right,
            `"${label.text}" text ends inside its box`,
          ).toBeLessThanOrEqual(label.box.right + 0.5);
        }

        // Each tick belongs to exactly one label: the one whose leader
        // brackets it.
        const owner = drawn.ticks.map((x) => {
          const owners = drawn.leaders.flatMap((leader, i) =>
            x >= leader.left - 0.5 && x <= leader.right + 0.5 ? [i] : [],
          );
          expect(
            owners,
            `the tick at ${x.toFixed(1)}px has one label`,
          ).toHaveLength(1);
          return owners[0];
        });
        const ticksOf = (i: number) =>
          owner.flatMap((o, t) => (o === i ? [t] : []));
        drawn.labels.forEach((label, i) => {
          const mine = ticksOf(i);
          expect(mine.length, `"${label.text}" names a tick`).toBeGreaterThan(
            0,
          );
          // A label names a run of adjacent ticks, and says which.
          expect(mine.at(-1)! - mine[0] + 1, `"${label.text}" is one run`).toBe(
            mine.length,
          );
          const first = expectedTicks[mine[0]];
          const last = expectedTicks[mine.at(-1)!];
          expect(label.text, `the label over ticks ${mine.join(", ")}`).toBe(
            drawn.compact
              ? refsLabel([...first.numbers, ...last.numbers])
              : dayRangeLabel(first.date, last.date),
          );
        });
        // A compact ruler lists the dates its numbers stand for.
        if (drawn.compact)
          expect(drawn.dateList).toEqual(
            expectedTicks.map(
              (tick) =>
                `${refsLabel(tick.numbers)} ${dayRangeLabel(tick.date, tick.date)}`,
            ),
          );

        // Labels closer than 56px merge: each label's centre (the middle of
        // the ticks it names, where its leader drops) is at least 56px from
        // the next one's.
        const anchors = drawn.leaders.map((l) => (l.left + l.right) / 2);
        for (let i = 1; i < anchors.length; i++)
          expect(
            anchors[i] - anchors[i - 1],
            `"${drawn.labels[i - 1].text}" to "${drawn.labels[i].text}"`,
          ).toBeGreaterThanOrEqual(56);

        // Overprint, measured on the text as drawn.
        const all = [...drawn.labels, ...drawn.bin];
        const meets = (
          a: { left: number; right: number; top: number; bottom: number },
          b: { left: number; right: number; top: number; bottom: number },
        ) =>
          a.left < b.right - 0.5 &&
          b.left < a.right - 0.5 &&
          a.top < b.bottom - 0.5 &&
          b.top < a.bottom - 0.5;
        const overprints = all.flatMap((a, i) =>
          all
            .slice(i + 1)
            .filter((b) => a.ink.some((x) => b.ink.some((y) => meets(x, y))))
            .map((b) => `"${a.text}" × "${b.text}"`),
        );
        // A leader drops from its ticks to its own label and crosses no
        // other label's text on the way.
        const crossings = drawn.leaders.flatMap((leader, i) => {
          const x = (leader.left + leader.right) / 2;
          return all
            .filter((other) => other !== drawn.labels[i])
            .filter((other) =>
              other.ink.some(
                (ink) =>
                  x > ink.left + 0.5 &&
                  x < ink.right - 0.5 &&
                  leader.top < ink.bottom - 0.5 &&
                  ink.top < leader.bottom - 0.5,
              ),
            )
            .map(
              (other) =>
                `the leader of "${drawn.labels[i].text}" × "${other.text}"`,
            );
        });
        expect([...overprints, ...crossings]).toEqual([]);

        // Orchestrator ruling on Sol: 2 and 3 Sep always share a label; 10 Sep
        // has its own only where the dateline is about 776px wide or more,
        // which is where 56px first fits between them. Within a few pixels of
        // that width the 56px rule above decides alone.
        if (id === "gpt-5-6-sol") {
          const tickOf = (date: string) =>
            expectedTicks.findIndex((tick) => tick.date === date);
          const [sep2, sep3, sep10] = [
            "2026-09-02",
            "2026-09-03",
            "2026-09-10",
          ].map(tickOf);
          expect(Math.min(sep2, sep3, sep10)).toBeGreaterThanOrEqual(0);
          expect(owner[sep3], "2 and 3 Sep share a label").toBe(owner[sep2]);
          const texts = drawn.labels.map((l) => l.text);
          if (drawn.plotWidth >= 780) {
            expect(owner[sep10], "10 Sep stands apart").not.toBe(owner[sep3]);
            if (!drawn.compact) {
              expect(texts).toContain("2–3 Sep 2026");
              expect(texts).toContain("10 Sep 2026");
            }
          } else if (drawn.plotWidth <= 770) {
            expect(owner[sep10], "10 Sep joins 2–3 Sep").toBe(owner[sep3]);
            expect(texts).not.toContain("2–3 Sep 2026");
          }
        }
      });

  test("a card offers Download CSV once, in its cover actions", async ({
    page,
  }) => {
    await openCard(page, "gpt-5-6-sol");
    const downloads = page
      .locator("article.mc")
      .getByRole("button", { name: /Download CSV/ });
    await expect(downloads).toHaveCount(1);
    await expect(page.locator(".mc-cover .mc-actions")).toContainText(
      "Download CSV",
    );
  });
});

test("provider ink on Sol's bars keeps 3:1 against both light band fills", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() =>
    localStorage.setItem("unibench-theme-v2", "light"),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openCard(page, "gpt-5-6-sol");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const result = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const rgba = (css: string) => {
      const sentinel = "#010203";
      ctx.fillStyle = sentinel;
      ctx.fillStyle = css;
      if (ctx.fillStyle === sentinel && css !== sentinel)
        throw new Error(`Unparsed colour ${css}`);
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255] as const;
    };
    const luminance = ([r, g, b]: readonly number[]) => {
      const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const contrast = (fg: string, bg: [number, number, number]) => {
      const [r, g, b, a] = rgba(fg);
      const mixed = [r, g, b].map((c, i) => c * a + bg[i] * (1 - a));
      const [hi, lo] = [luminance(mixed), luminance(bg)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const fills: [number, number, number][] = [
      [255, 255, 255],
      [0xee, 0xf0, 0xf4],
    ];
    const bars = [...document.querySelectorAll(".mc .ev-bar")].filter(
      (bar) => bar.getClientRects().length,
    );
    const low: string[] = [];
    let lowest = Infinity;
    for (const bar of bars) {
      const colour = getComputedStyle(bar).backgroundColor;
      for (const fill of fills) {
        const ratio = contrast(colour, fill);
        lowest = Math.min(lowest, ratio);
        if (ratio < 3)
          low.push(`${colour} on rgb(${fill.join(",")}): ${ratio.toFixed(2)}`);
      }
    }
    return { bars: bars.length, lowest, low: [...new Set(low)] };
  });
  expect(result.bars).toBeGreaterThan(0);
  expect(result.low).toEqual([]);
  expect(result.lowest).toBeGreaterThanOrEqual(3);
});
