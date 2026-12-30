import { expect, type Page } from "@playwright/test";

// The pages that tell something on a pinned stage (src/pulse/TaleStage.tsx).
export const SCREENS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "low window", width: 1180, height: 700 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 440, height: 764 },
  { name: "small phone", width: 320, height: 568 },
  { name: "phone on its side", width: 844, height: 390 },
];
export const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
};
/** Goes to a picture with the buttons beside it, and waits till it is read. */
export async function stand(page: Page, i: number) {
  const button = page.locator(".tale-fuse button").nth(i);
  await button.click();
  await expect(button).toHaveAttribute("aria-current", "step");
  await expect(page.locator(".tale-words > [data-on]")).toHaveCSS(
    "transform",
    "none",
  );
}
/** What has to hold for a stage at any size. */
export const look = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    const [stage, words, picture] = [
      ".tale-stage",
      ".tale-words > [data-on]",
      ".tale-stage canvas",
    ].map(box);
    const over = document.documentElement;
    const cut = [...document.querySelectorAll(".tale-stage button")]
      .filter((button) => (button as HTMLElement).offsetParent)
      .filter((button) => {
        const { left, right, bottom } = button.getBoundingClientRect();
        return left < -0.5 || right > innerWidth + 0.5 || bottom > innerHeight;
      })
      .map((button) => button.textContent || button.getAttribute("aria-label"));
    return {
      cut,
      sideways: over.scrollWidth - over.clientWidth,
      covered:
        words.bottom > picture.top + 16 &&
        words.right > picture.left + 16 &&
        words.top < picture.bottom &&
        words.left < picture.right,
      picture: picture.width >= 200 && picture.height >= 120,
      inside: stage.height <= innerHeight + 1 && words.bottom <= innerHeight,
    };
  });
export const GOOD = {
  ...{ cut: [], sideways: 0, covered: false, picture: true, inside: true },
};
