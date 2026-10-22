import { expect, test } from "@playwright/test";

// Frontier Pulse and the dashboard during the cosmic redesign (SPEC D-14).
// The dashboard now stands on the cosmic tokens (docs/COSMIC.md); Pulse keeps
// the Midnight Pro system until its own restyle (U18), which restores true
// parity. Until then each side is held to its own system, so neither can
// drift unnoticed: the dashboard to the cosmic tokens, Pulse to a frozen
// snapshot of Midnight Pro as it shipped. The reference file itself stays
// byte-identical (Python tests).

/** The dashboard's cosmic system: ground, text and the cursor's fill. */
const COSMIC = {
  theme: "dark",
  background: "rgb(14, 8, 4)",
  text: "rgb(243, 233, 220)",
  // The primary action is the cursor: a solid LOCK fill.
  accent: "rgb(255, 208, 138)",
  // The legacy --sans stays Inter until each view moves to mono (D-3).
  font: '"Inter Variable"',
};

/** Pulse's Midnight Pro system, frozen at 71f1918 (dark). */
const MIDNIGHT_SNAPSHOT = {
  theme: "dark",
  background: "rgb(11, 13, 18)",
  text: "rgb(230, 232, 238)",
  accent: "rgb(255, 162, 76)",
  font: '"Inter Variable"',
};

for (const theme of ["dark"] as const) {
  for (const width of [1440, 1920]) {
    test(`Pulse matches the dashboard's ${theme} design system at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1080 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(
        (value) => localStorage.setItem("unibench-theme-v2", value),
        theme,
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
        const face = (selector: string) =>
          getComputedStyle(document.querySelector(selector)!)
            .fontFamily.split(",")[0]
            .trim();
        return {
          theme: document.documentElement.dataset.theme,
          background: body.backgroundColor,
          text: body.color,
          font: body.fontFamily.split(",")[0].trim(),
          faces: [".hero-title", ".masthead", ".transport", ".eyebrow"].map(
            face,
          ),
          interLoaded: document.fonts.check('700 64px "Inter Variable"'),
          accent: getComputedStyle(document.querySelector("#legacy-link")!)
            .backgroundColor,
        };
      });
      expect({
        theme: pulse.theme,
        background: pulse.background,
        text: pulse.text,
        accent: pulse.accent,
        font: pulse.font,
      }).toEqual(MIDNIGHT_SNAPSHOT);
      expect(new Set(pulse.faces)).toEqual(new Set([MIDNIGHT_SNAPSHOT.font]));
      expect(pulse.interLoaded).toBe(true);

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
