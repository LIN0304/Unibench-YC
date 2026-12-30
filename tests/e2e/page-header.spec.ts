import { expect, test, type Page } from "@playwright/test";

// Every workspace that renders the shared App page header with content.
// Journal, Model card, Evidence and Score router bring their own masthead, and
// Pulse studio keeps the header in the DOM but hidden behind the embedded
// journal, so none of them has a header to measure here.
const views = [
  "dashboard",
  "reviews",
  "frontier",
  "live",
  "observatory",
  "models",
  "monitor",
  "explore",
  "ontology",
  "releases",
  "sources",
  "compare",
] as const;

// 768 is inside the 761-1000px band where the header stacks into a column
// (the title block above its action). The title block once kept a 340px
// flex-basis meant for the row layout there, which a column reads as a
// height: a ~270px empty band above the action. 1440 is the wide row.
const widths = [768, 1440] as const;

// Each test loads one workspace at one width, and the WebGL workspaces
// (Observatory, Overview) can take most of the default 30s budget to load on
// a busy machine. 90s is a floor, not a cap, so a lone re-run with a longer
// --timeout still gets all of it.
test.beforeEach(({}, testInfo) => {
  testInfo.setTimeout(Math.max(testInfo.timeout, 90_000));
});

type HeaderGeometry = {
  direction: string;
  blockHeight: number;
  contentHeight: number;
  overlaps: string[];
  headerOverflow: number;
};

async function measureHeader(page: Page): Promise<HeaderGeometry> {
  return page.evaluate(() => {
    const header = document.querySelector<HTMLElement>(".page-header")!;
    const block = header.firstElementChild as HTMLElement;
    // The content height is the span of the block's own rendered children
    // (the title and description, plus the description's top margin, which
    // sits between them), so a flex basis or a stretched box that makes the
    // block taller than what it holds shows up as the difference.
    const parts = [...block.children].filter(
      (child) => getComputedStyle(child).display !== "none",
    );
    const top = Math.min(...parts.map((p) => p.getBoundingClientRect().top));
    const bottom = Math.max(
      ...parts.map((p) => p.getBoundingClientRect().bottom),
    );
    const intersects = (a: DOMRect, b: DOMRect) =>
      a.width > 0 &&
      a.height > 0 &&
      b.width > 0 &&
      b.height > 0 &&
      a.left < b.right &&
      b.left < a.right &&
      a.top < b.bottom &&
      b.top < a.bottom;
    const text = [
      header.querySelector(".page-title"),
      header.querySelector(".page-description"),
    ].filter((node): node is Element => Boolean(node));
    // Each control is checked on its own: the actions row can be wider than
    // its buttons, but a button is what would sit on top of the words.
    const controls = [
      ...header.querySelectorAll(".header-actions > :is(a, button)"),
    ];
    const overlaps: string[] = [];
    for (const control of controls)
      for (const node of text)
        if (
          intersects(
            control.getBoundingClientRect(),
            node.getBoundingClientRect(),
          )
        )
          overlaps.push(
            `${control.textContent?.trim()} over ${node.className}`,
          );
    return {
      direction: getComputedStyle(header).flexDirection,
      blockHeight: block.getBoundingClientRect().height,
      contentHeight: bottom - top,
      overlaps,
      headerOverflow: header.scrollWidth - header.clientWidth,
    };
  });
}

// One test per workspace and width, so each loads its page once and a slow
// load at one width cannot eat the other width's time.
for (const width of widths) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const view of views) {
      test(`${view}: the page header's title block is as tall as its content, clear of the action`, async ({
        page,
      }) => {
        await page.goto(`/dashboard?view=${view}`);
        const header = page.locator(".page-header");
        await expect(header.locator(".page-title")).toBeVisible();
        // Comparison Lab keeps its actions beside the table they act on.
        if (view !== "compare")
          await expect(
            header.locator(".header-actions > :is(a, button)").first(),
          ).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        // Poll so a late web font or a data-driven relayout cannot be read
        // half way; every figure must hold together in one reading. A
        // failure names the measured heights, so the report says how big
        // the band is.
        await expect
          .poll(
            async () => {
              const geometry = await measureHeader(page);
              const band = geometry.blockHeight - geometry.contentHeight;
              return {
                height:
                  Math.abs(band) <= 24
                    ? "fits its content"
                    : `${Math.round(geometry.blockHeight)}px block for ${Math.round(geometry.contentHeight)}px of content in a ${geometry.direction} header`,
                overlaps: geometry.overlaps,
                overflow:
                  geometry.headerOverflow > 1
                    ? `${geometry.headerOverflow}px`
                    : "none",
              };
            },
            { message: `${view} at ${width}px`, timeout: 15_000 },
          )
          .toEqual({
            height: "fits its content",
            overlaps: [],
            overflow: "none",
          });
      });
    }
  });
}
