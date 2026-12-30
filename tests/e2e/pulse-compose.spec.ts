import { expect, test, type Frame, type Page } from "@playwright/test";

// The composition of Frontier Pulse (public/continuum/pulse/96-compose.css):
// one margin on a phone, one statement per fact in Scenario, the results kept
// in view while the sheet is used, and marks that light once, on an event.

const PHONE = { width: 393, height: 683 };

async function open(
  page: Page,
  path: "/pulse/studio" | "/dashboard?view=continuum",
  size: { width: number; height: number },
  motion: "reduce" | "no-preference" = "reduce",
) {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: motion });
  await page.goto(path);
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
async function chapter(frame: Frame, act: number) {
  await frame.evaluate((value) => (window as any).__CONTINUUM__.go(value), act);
  await expect(frame.locator("body")).toHaveAttribute("data-act", String(act));
}

for (const path of ["/pulse/studio", "/dashboard?view=continuum"] as const)
  for (const [size, margin] of [
    [PHONE, 20],
    [{ width: 320, height: 640 }, 16],
  ] as const)
    test(`every chapter starts and ends on the same two lines at ${size.width}px (${path})`, async ({
      page,
    }) => {
      const frame = await open(page, path, size);
      for (let act = 1; act < 8; act++) {
        await chapter(frame, act);
        const at = await frame.evaluate(() => {
          const panel = document.querySelector(".panel.active")!;
          const label = panel.querySelector(".eyebrow > span")!;
          const link = panel.querySelector(".eyebrow > .pj-open")!;
          const title = panel.querySelector(".pj-kicker")!;
          // Where the words of each of the headline's lines begin.
          const words = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
          const boxes: DOMRect[] = [];
          while (words.nextNode()) {
            if (!words.currentNode.nodeValue!.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(words.currentNode);
            boxes.push(...range.getClientRects());
          }
          const lines = boxes.filter(
            (b, i, all) => !i || b.top > all[i - 1].top + 8,
          );
          return {
            label: label.getBoundingClientRect().left,
            link: innerWidth - link.getBoundingClientRect().right,
            lines: lines.map((b) => b.left),
            sideways: document.documentElement.scrollWidth - innerWidth,
          };
        });
        const near = (x: number) => Math.abs(x - margin) <= 1;
        expect(near(at.label), `${act} label at ${at.label}`).toBe(true);
        expect(near(at.link), `${act} link ends ${at.link} in`).toBe(true);
        expect(
          at.lines.length >= 2 && at.lines.every(near),
          `${act} headline lines at ${at.lines}`,
        ).toBe(true);
        expect(at.sideways, `${act} scrolls sideways`).toBeLessThanOrEqual(0);
      }
    });

test("Scenario states its cutoff once and writes out its sum", async ({
  page,
}) => {
  const frame = await open(page, "/dashboard?view=continuum", {
    width: 1440,
    height: 900,
  });
  await chapter(frame, 7);
  const panel = frame.locator(".panel.active");
  await expect(panel.locator(".pj-sc-live")).toBeHidden();
  // The words of each control, and no codes or shorthand.
  for (const name of [
    "Score cutoff",
    "Work items",
    "Models per item",
    "Checks per item",
    "Retries per item",
    "Time per call",
    "Cost per call",
  ])
    await expect(panel.locator(".policy-panel")).toContainText(name);
  await expect(panel).not.toContainText(/fan-out|call slots|USD \/ call/i);
  // Two by default: the verified plan, marked but not in the reader's cream.
  const pressed = panel.locator('[data-policy-preset][aria-pressed="true"]');
  await expect(pressed).toHaveText("Verified");
  await expect(panel.locator(".pj-sc-mix")).toHaveText(
    "2 models per item, 1 check, 1 retry.",
  );
  await expect(panel.locator(".pj-sc-flow-note")).toHaveText(
    "12 items × 2 models + 12 checks = 36 calls. Each item can be retried once, so 72 at most.",
  );
  await expect(panel.locator(".policy-stat:nth-child(2) b")).toHaveText("36");
  // The level in force is the raised one of the three.
  await expect(pressed).toHaveCSS("background-color", "rgb(52, 43, 36)");

  // A preset is a level of care: what the reader typed stays as it was.
  const items = panel.locator('input[data-policy="items"]');
  await items.focus();
  await items.press("ArrowRight");
  await panel.locator('input[data-policy="usd"]').fill("0.5");
  await panel.locator('[data-policy-preset="redundant"]').click();
  await expect(items).toHaveValue("13");
  await expect(panel.locator('input[data-policy="usd"]')).toHaveValue("0.5");
  await expect(pressed).toHaveText("Redundant");
  await expect(pressed).toHaveCount(1);
  await expect(pressed).toHaveCSS("background-color", "rgb(52, 43, 36)");
  // The plan asks for more models than pass: the sum says which it used.
  await expect(panel.locator(".pj-sc-mix")).toContainText("3 models per item");
  await expect(panel.locator(".pj-sc-flow-note")).toContainText(
    "2 models (only 2 pass)",
  );
});

test("on a phone the results stay in view while the sheet is used", async ({
  page,
}) => {
  const frame = await open(page, "/dashboard?view=continuum", PHONE);
  await chapter(frame, 7);
  const panel = frame.locator(".panel.active");
  const cost = panel.getByRole("spinbutton", { name: /cost/i });
  await cost.scrollIntoViewIfNeeded();
  await cost.fill("0.1");
  const read = () =>
    frame.evaluate(() => {
      const panel = document.querySelector<HTMLElement>(".panel.active")!;
      const field = panel.querySelector(".unit-assumptions")!;
      panel.scrollTop += field.getBoundingClientRect().top - 300;
      const live = panel.querySelector(".pj-sc-live")!;
      const box = live.getBoundingClientRect();
      const bar = document
        .querySelector(".masthead")!
        .getBoundingClientRect().bottom;
      return {
        under: Math.round(box.top - bar),
        words: (live as HTMLElement).innerText.replace(/\s+/g, " "),
        calls: panel.querySelector(".policy-stat:nth-child(3) b")!.textContent,
        cost: panel
          .querySelector(".scenario-estimates > span:last-child b")!
          .textContent!.split("–")
          .pop(),
        hidden: live.getAttribute("aria-hidden"),
      };
    });
  const at = await read();
  expect(at.under).toBeGreaterThanOrEqual(0);
  expect(at.under).toBeLessThanOrEqual(2);
  expect(at.words).toContain(`Max calls ${at.calls}`);
  expect(at.words).toContain(`Max cost ${at.cost}`);
  // The figures themselves are read by assistive technology; the strip is a
  // second picture of them.
  expect(at.hidden).toBe("true");
});

for (const motion of ["no-preference", "reduce"] as const)
  test(`a result that starts to pass lights ${motion === "reduce" ? "nothing with motion reduced" : "once"}`, async ({
    page,
  }) => {
    const frame = await open(page, "/dashboard?view=continuum", PHONE, motion);
    await chapter(frame, 7);
    // The chapter has arrived: its own marks have finished growing.
    await expect(
      frame.locator(".panel.horizon.active .pj-sc-dot[data-pj-ghost]"),
    ).toHaveCount(2);
    await expect(
      frame.locator(".panel.horizon[data-pj-sc-arrive]"),
    ).toHaveCount(0);
    const lit = await frame.evaluate(async () => {
      const panel = document.querySelector(".panel.active")!;
      const gate = panel.querySelector<HTMLInputElement>(
        '.policy-control input[type="range"]',
      )!;
      const ghosts = () =>
        panel.querySelectorAll(".pj-sc-dot[data-pj-ghost]").length;
      const before = ghosts();
      gate.value = "10";
      gate.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      const lights = document
        .getAnimations()
        .filter((a) => a.id === "pj-sc-light");
      return { passed: before - ghosts(), lights: lights.length };
    });
    expect(lit.passed).toBeGreaterThan(0);
    expect(lit.lights).toBe(motion === "reduce" ? 0 : lit.passed);
    // Leaving and coming back lights nothing again.
    await chapter(frame, 6);
    await chapter(frame, 7);
    const again = await frame.evaluate(
      () =>
        new Promise<number>((done) => {
          let seen = 0;
          const end = performance.now() + 1500;
          const look = () => {
            seen += document
              .getAnimations()
              .filter((a) => a.id === "pj-sc-light").length;
            if (performance.now() < end) requestAnimationFrame(look);
            else done(seen);
          };
          look();
        }),
    );
    expect(again).toBe(0);
  });

/** Cells of a cohort of this kind, so the reading is not tied to one report. */
const pick = (frame: Frame, kind: "largest" | "wordless") =>
  frame.evaluate((want) => {
    const story = (window as any).__CONTINUUM__;
    const groups: Record<string, any[]> = {};
    for (const o of story.index.data.observations)
      (groups[`${o.sourceId}|${o.benchmarkId}`] ??= []).push(o);
    const scored = (g: any[]) => g.filter((o) => o.value !== null).length;
    const group =
      want === "wordless"
        ? Object.values(groups).find((g) => !scored(g))!
        : Object.values(groups)
            .filter((g) => scored(g) > 9)
            .sort((a, b) => b.length - a.length)[0];
    story.selectCell(group[0].id);
    return group.length;
  }, kind);

for (const width of [320, 360, 393])
  test(`the largest amounts fit their places at ${width}px`, async ({
    page,
  }) => {
    const frame = await open(page, "/dashboard?view=continuum", {
      width,
      height: 683,
    });
    await chapter(frame, 7);
    const size = await pick(frame, "largest");
    await frame.evaluate(() =>
      (window as any).__LAB__.setPolicy({
        gate: 0,
        items: 100,
        fanout: 4,
        checks: 3,
        retries: 3,
        seconds: 120,
        usd: 10,
      }),
    );
    const panel = frame.locator(".panel.active");
    await expect(panel.locator(".pj-sc-live")).toHaveText(
      `Passing${size} / ${size}Max calls2,800Max cost$28,000.00`,
    );
    await expect(panel.locator(".scenario-estimates b")).toHaveText([
      "23.3–93.3 h",
      "$7,000.00–$28,000.00",
    ]);
    // Every number inside its own cell, and no two of a row nearer than 6px.
    const spills = await panel.evaluate((root) => {
      const box = (el: Element) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect();
      };
      const out: string[] = [];
      for (const row of [
        ".policy-stats",
        ".scenario-estimates",
        ".pj-sc-live",
      ]) {
        const cells = [...root.querySelectorAll(`${row} > *`)];
        const numbers = cells.map((cell) => box(cell.querySelector("b")!));
        numbers.forEach((n, i) => {
          const cell = cells[i].getBoundingClientRect();
          if (n.right > cell.right + 0.5) out.push(`${row} ${i} spills`);
          const next = numbers[i + 1];
          if (next && next.top < n.bottom && next.left < n.right + 6)
            out.push(`${row} ${i} touches ${i + 1}`);
        });
      }
      return out;
    });
    expect(spills).toEqual([]);

    // Backwards through the sheet, every control lands clear of the strip.
    await panel.locator('input[data-policy="conditions"]').focus();
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press("Shift+Tab");
      const clear = await panel.evaluate((root) => {
        const el = document.activeElement!;
        const name = el.closest("label")?.querySelector("span") ?? el;
        return (
          name.getBoundingClientRect().top -
          root.querySelector(".pj-sc-live")!.getBoundingClientRect().bottom
        );
      });
      expect(clear, `control ${i} back`).toBeGreaterThanOrEqual(0);
    }
  });

test("a report without scores says so once and offers no cutoff", async ({
  page,
}) => {
  const frame = await open(page, "/dashboard?view=continuum", PHONE);
  await chapter(frame, 7);
  const size = await pick(frame, "wordless");
  const panel = frame.locator(".panel.active");
  const gate = panel.locator('input[data-policy="gate"]');
  await expect(gate).toBeDisabled();
  await expect(panel.locator(".pj-sc-pass")).toHaveText(
    `${size} results, none with a score`,
  );
  await expect(panel.locator(".pj-sc-flow-note")).toHaveText(
    "No scores to plan from, so no calls are planned.",
  );
  await expect(panel).not.toContainText(/No numeric observations|Nothing pass/);
  await expect(panel.locator(".scenario-gate small")).toHaveText(
    "This report prints no scores here, so there is nothing to cut off.",
  );
  await pick(frame, "largest");
  await expect(gate).toBeEnabled();
});

test("figures land on the plan's own numbers while a slider moves", async ({
  page,
}) => {
  const frame = await open(
    page,
    "/dashboard?view=continuum",
    PHONE,
    "no-preference",
  );
  await chapter(frame, 7);
  await pick(frame, "largest");
  await frame.evaluate(() =>
    (window as any).__LAB__.setPolicy({ gate: 0, checks: 3, retries: 3 }),
  );
  const seen = await frame.evaluate(async () => {
    const studio = document.querySelector("#scenario-studio")!;
    const items = studio.querySelector<HTMLInputElement>("#inline-items")!;
    const most = () =>
      studio.querySelector(".policy-stat:nth-child(3) b")!.textContent!;
    const steps = new Set<string>();
    for (const value of ["20", "35", "50", "80", "100"]) {
      items.value = value;
      items.dispatchEvent(new Event("input", { bubbles: true }));
      for (let i = 0; i < 4; i++) {
        await new Promise(requestAnimationFrame);
        steps.add(most());
      }
    }
    await new Promise((done) => setTimeout(done, 900));
    return {
      rolled: steps.size,
      planned: studio.querySelector(".policy-stat:nth-child(2) b")!.textContent,
      most: most(),
      flow: [...studio.querySelectorAll(".policy-flow b")].map(
        (b) => b.textContent,
      ),
    };
  });
  // Two models an item (the default) and three checks: 100 x 5, four tries.
  expect(seen.planned).toBe("500");
  expect(seen.most).toBe("2,000");
  expect(seen.flow).toEqual(["100", "200", "4"]);
  expect(seen.rolled).toBeGreaterThan(5);
});
