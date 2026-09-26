import { expect, test } from "@playwright/test";

// Frontier Pulse is the site's journal and shares the dashboard's Midnight Pro
// system: the same typeface, page surface, text colour and amber accent, in
// both themes. The reference file itself stays byte-identical (Python tests).
for (const theme of ["dark", "light"] as const) {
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
      expect(pulse.theme).toBe(theme);
      expect(dashboard.theme).toBe(theme);
      expect(pulse.background).toBe(dashboard.background);
      expect(pulse.text).toBe(dashboard.text);
      expect(pulse.accent).toBe(dashboard.accent);
      expect(pulse.font).toBe(dashboard.font);
      expect(new Set(pulse.faces)).toEqual(new Set([dashboard.font]));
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
