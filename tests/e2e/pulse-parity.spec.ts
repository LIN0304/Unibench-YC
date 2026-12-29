import { expect, test } from "@playwright/test";

// Frontier Pulse and the dashboard are one design system (docs/COSMIC.md): the
// same ground, text, ember primary action and typeface, in one dark
// theme. Both sides are held to the same values, so neither can drift
// unnoticed. The reference file itself stays byte-identical (Python tests).

/** The cosmic system: ground, text and the primary action. */
const COSMIC = {
  theme: "dark",
  background: "rgb(5, 4, 3)",
  text: "rgb(230, 224, 218)",
  // The one primary action: an ember fill.
  accent: "rgb(255, 122, 26)",
  font: '"Inter Variable"',
};
/** Titles, on both sides (src/cosmic/kit.css, pulse/99-kit.css). */
const DISPLAY = '"Newsreader Display"';

// A "light" left in localStorage by an earlier version changes neither.
for (const stored of ["dark", "light"] as const) {
  for (const width of [1440, 1920]) {
    test(`Pulse matches the dashboard's design system at ${width}px (stored theme: ${stored})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1080 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(
        (value) => localStorage.setItem("unibench-theme-v2", value),
        stored,
      );

      await page.goto("/dashboard?view=dashboard");
      await expect(page.locator(".app-shell")).toBeVisible();
      const dashboard = await page.evaluate(() => {
        const body = getComputedStyle(document.body);
        const primary = document.querySelector(".page-header .button.primary")!;
        return {
          theme: document.documentElement.dataset.theme,
          background: body.backgroundColor,
          text: body.color,
          font: body.fontFamily.split(",")[0].trim(),
          accent: getComputedStyle(primary).backgroundColor,
        };
      });
      expect(dashboard).toEqual(COSMIC);
      await expect(page.locator("h1.page-title")).toHaveCSS(
        "font-family",
        new RegExp(`^${DISPLAY}`),
      );

      await page.goto("/continuum/pulse.html");
      await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
      await page.evaluate(() => document.fonts.ready);
      const pulse = await page.evaluate(() => {
        const body = getComputedStyle(document.body);
        // The face the words themselves are set in: a heading's letters are
        // boxes of their own.
        const face = (selector: string) =>
          getComputedStyle(document.querySelector(selector)!)
            .fontFamily.split(",")[0]
            .trim();
        return {
          theme: document.documentElement.dataset.theme,
          background: body.backgroundColor,
          text: body.color,
          font: body.fontFamily.split(",")[0].trim(),
          title: face(".hero-title .kinetic-letter"),
          faces: ["#search-open", "#progress-label", ".eyebrow > span"].map(
            face,
          ),
          prose: face(".hero-note p"),
          fonts: ['400 18px "Inter Variable"', '600 64px "Inter Variable"'].map(
            (font) => document.fonts.check(font),
          ),
          accent: getComputedStyle(document.querySelector(".pj-cta")!)
            .backgroundColor,
        };
      });
      expect({
        theme: pulse.theme,
        background: pulse.background,
        text: pulse.text,
        accent: pulse.accent,
        font: pulse.font,
      }).toEqual(dashboard);
      expect(new Set(pulse.faces)).toEqual(new Set([COSMIC.font]));
      expect(pulse.title).toBe(DISPLAY);
      expect(pulse.prose).toBe(COSMIC.font);
      expect(pulse.fonts).toEqual([true, true]);

      const layout = await page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        const title = box(".hero-title"),
          rail = box(".frontier-rail");
        return {
          titleBottom: title.bottom,
          railTop: rail.top,
          scroll: document.documentElement.scrollWidth,
          width: innerWidth,
        };
      });
      expect(layout.titleBottom).toBeLessThan(layout.railTop);
      expect(layout.scroll).toBeLessThanOrEqual(layout.width);
    });
  }
}
