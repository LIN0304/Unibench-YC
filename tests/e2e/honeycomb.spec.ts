// A mark is a dot or a honeycomb cell; the square tile is the company's icon
// and nothing else (docs/DESIGN.md, "Dots, cells and tiles"). This looks at
// what each page really paints and lists every small filled or outlined
// square, on the full pages, the simple ones and Frontier Pulse.
import { expect, test, type Page } from "@playwright/test";

/** Small squares the page paints, by what holds them. The company icon and
 *  the line icons on buttons are not marks. */
const squares = (page: Page) =>
  page.evaluate(() => {
    const found = new Map<string, number>();
    const seen = (colour: string) => {
      const [r = 0, g = 0, b = 0, a = 1] = (
        colour.match(/[\d.]+/g) ?? [0, 0, 0, 0]
      ).map(Number);
      const unit = /^color\(/.test(colour) ? 255 : 1;
      return a * Math.max(r, g, b) * unit >= 70;
    };
    const small = (w: number, h: number) =>
      Math.min(w, h) >= 4 &&
      Math.max(w, h) <= 24 &&
      Math.max(w, h) / Math.min(w, h) < 1.6;
    const name = (el: Element) =>
      [el.parentElement, el]
        .map(
          (e) =>
            e && `${e.tagName.toLowerCase()}.${e.getAttribute("class") ?? ""}`,
        )
        .join(" > ");
    const add = (el: Element, pseudo = "") => {
      const key = name(el) + pseudo;
      found.set(key, (found.get(key) ?? 0) + 1);
    };
    for (const el of document.querySelectorAll("body *")) {
      if (
        el.closest(
          ".company-mark, .brand-glyph, .brand, .pj-glyph, .lucide, .pj-dock-icon, mask, clipPath, defs",
        )
      )
        continue;
      const box = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!box.width || cs.visibility === "hidden" || cs.opacity === "0")
        continue;
      if (el instanceof SVGElement) {
        if (
          el.tagName === "rect" &&
          small(box.width, box.height) &&
          (seen(cs.fill) || seen(cs.stroke))
        )
          add(el);
        continue;
      }
      for (const pseudo of ["", "::before", "::after"]) {
        const s = pseudo ? getComputedStyle(el, pseudo) : cs;
        if (pseudo && /^(none|normal)$/.test(s.content)) continue;
        // A control or a box with words in it is not a mark.
        if (
          !pseudo &&
          (el.textContent!.trim() ||
            el.childElementCount ||
            el.matches("a, button, input, select, img, video, canvas, iframe"))
        )
          continue;
        const w = pseudo ? parseFloat(s.width) : box.width;
        const h = pseudo ? parseFloat(s.height) : box.height;
        if (!small(w, h)) continue;
        const edge =
          parseFloat(s.borderTopWidth) > 0 &&
          parseFloat(s.borderLeftWidth) > 0 &&
          seen(s.borderTopColor);
        if (!edge && !seen(s.backgroundColor)) continue;
        // Cut to a cell or a dot, by itself or by the strip that holds it.
        const cut =
          s.clipPath !== "none" ||
          s.transform.includes("0.7071") ||
          parseFloat(s.borderTopLeftRadius) >= Math.min(w, h) * 0.3 ||
          s.borderTopLeftRadius.endsWith("%") ||
          [s, cs, getComputedStyle(el.parentElement!)].some(
            (style) => style.maskImage !== "none",
          );
        if (!cut) add(el, pseudo);
      }
    }
    return [...found].map(([what, n]) => `${n} × ${what}`);
  });

/** Down the page and back, so that everything has arrived. */
async function walk(page: Page) {
  await page.evaluate(async () => {
    const end = Math.min(document.documentElement.scrollHeight, 9000);
    for (let y = 0; y < end; y += 900) {
      scrollTo(0, y);
      await new Promise((next) => setTimeout(next, 60));
    }
    scrollTo(0, 0);
  });
}

const VIEWS = [
  "dashboard",
  "models",
  "models&replay=1&released=all",
  "releases",
  "observatory",
  "explore&map=treemap",
  "explore&map=network",
  "compare",
  "frontier",
  "monitor",
  "live",
  "reviews",
  "sources",
  "journal",
  "launches",
  "model&model=gpt-6-astra",
];

for (const view of VIEWS)
  test(`no square mark on the full page: ${view}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator("h1").first()).toBeVisible();
    await walk(page);
    expect(await squares(page)).toEqual([]);
  });

test.describe("simple pages", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const url of [
    "/",
    "/dashboard?view=dashboard",
    "/dashboard?view=models",
    "/dashboard?view=compare",
    "/dashboard?view=live",
    "/dashboard?view=space",
  ])
    test(`no square mark on ${url}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(url);
      await expect(page.locator("h1").first()).toBeVisible();
      await walk(page);
      expect(await squares(page)).toEqual([]);
    });
});

test("no square mark in any chapter of Frontier Pulse", async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/continuum/pulse.html?mode=home");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  for (let act = 0; act < 8; act++) {
    await page.evaluate(
      (value) =>
        (
          window as unknown as { __CONTINUUM__: { go: (n: number) => void } }
        ).__CONTINUUM__.go(value),
      act,
    );
    await expect(page.locator("body")).toHaveAttribute("data-act", String(act));
    expect(await squares(page), `chapter ${act}`).toEqual([]);
  }
});
