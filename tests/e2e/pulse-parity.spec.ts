import { expect, test } from "@playwright/test";

// Frontier Pulse and the dashboard are one design system (docs/COSMIC.md): the
// same warm ground, text, cream primary action and terminal type, in one dark
// theme. Both sides are held to the same values, so neither can drift
// unnoticed. The reference file itself stays byte-identical (Python tests).

/** The cosmic system: ground, text and the cursor's fill. */
const COSMIC = {
  theme: "dark",
  background: "rgb(14, 8, 4)",
  text: "rgb(243, 233, 220)",
  // The primary action is the cursor: a solid LOCK fill.
  accent: "rgb(255, 208, 138)",
  // Running prose stays Inter (D-3).
  font: '"Inter Variable"',
};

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
          faces: [
            ".hero-title .kinetic-letter",
            "#search-open",
            "#progress-label",
            ".eyebrow > span",
          ].map(face),
          prose: face(".hero-note p"),
          fonts: [
            '400 14px "IBM Plex Mono"',
            '700 64px "IBM Plex Mono"',
            '400 18px "Inter Variable"',
          ].map((font) => document.fonts.check(font)),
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
      expect(new Set(pulse.faces)).toEqual(new Set(['"IBM Plex Mono"']));
      expect(pulse.prose).toBe(COSMIC.font);
      expect(pulse.fonts).toEqual([true, true, true]);

      const layout = await page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        const title = box(".hero-title"),
          rail = box(".frontier-rail");
        return {
          titleRight: title.right,
          railLeft: rail.left,
          scroll: document.documentElement.scrollWidth,
          width: innerWidth,
        };
      });
      expect(layout.titleRight).toBeLessThan(layout.railLeft);
      expect(layout.scroll).toBeLessThanOrEqual(layout.width);
    });
  }
}
