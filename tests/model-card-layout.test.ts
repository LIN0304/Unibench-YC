import { describe, expect, it } from "vitest";
import { cardInputs, getModelCard } from "../src/lib/modelCardData";
import {
  DATELINE,
  datelineLayout,
  datelineSlotScale,
  dayRangeLabel,
  dayOf,
  familyLayout,
  formatDay,
  labelWidth,
} from "../src/lib/modelCardLayout";
import type { DatelineLayout } from "../src/lib/modelCardLayout";
import type { ModelCard } from "../src/lib/modelCard.types";

const REGISTRY_ONLY = [
  "gemini-3-8-live",
  "gemini-3-8-live-extended-thinking",
  "qwen3-8-omni-flash",
  "qwen3-8-livetranslate-flash-realtime",
  "qwen-mt-uni",
  "happyoyster-1-0-adventure",
];
const ids = [...cardInputs.models.map((m) => m.id), ...REGISTRY_ONLY];
const cards: [string, ModelCard][] = ids.map((id) => [
  id,
  getModelCard(id).card!,
]);
const card = (id: string) => getModelCard(id).card!;
const WIDTHS = [358, 768, 1238];

/** Every printed box on the ruler row(s): labels and the Undated label. */
function boxes(layout: DatelineLayout) {
  const list = layout.labels.map((label) => ({
    text: label.text,
    row: label.row,
    left: label.left,
    right: label.left + label.width,
  }));
  if (layout.bin)
    list.push({
      text: layout.bin.label,
      row: 0,
      left: layout.bin.labelLeft,
      right: layout.bin.labelLeft + layout.bin.labelWidth,
    });
  return list;
}

/**
 * Labels inside the dateline, apart on each row, leaders clear, slots
 * apart. Returns what is wrong, in words, so a sweep over thousands of
 * layouts asserts once per layout instead of once per comparison.
 */
function overprints(id: string, c: ModelCard, width: number): string[] {
  const layout = datelineLayout(c, { width });
  const printed = boxes(layout);
  const wrong: string[] = [];
  const at = `${id} @${width}`;
  for (const box of printed) {
    if (box.left < 0) wrong.push(`${at}: "${box.text}" starts outside`);
    if (box.right > width + 0.5)
      wrong.push(`${at}: "${box.text}" ends outside`);
  }
  for (let i = 0; i < printed.length; i++)
    for (let j = i + 1; j < printed.length; j++) {
      const a = printed[i];
      const b = printed[j];
      if (a.row !== b.row) continue;
      if (!(a.right <= b.left || b.right <= a.left))
        wrong.push(`${at}: "${a.text}" / "${b.text}" overprint`);
    }
  // A second-row label's leader never crosses a first-row label.
  for (const label of layout.labels.filter((l) => l.row === 1))
    for (const first of layout.labels.filter((l) => l.row === 0))
      if (
        label.anchor >= first.left &&
        label.anchor <= first.left + first.width
      )
        wrong.push(`${at}: leader to "${label.text}" crosses "${first.text}"`);
  // Slots never touch: at least the minimum slot width apart.
  const all = [...layout.slots, ...layout.undatedSlots];
  for (let i = 1; i < all.length; i++)
    if (all[i].x - all[i - 1].x < DATELINE.slotMin - 0.01)
      wrong.push(`${at}: slots ${all[i - 1].number} and ${all[i].number}`);
  // Report numbers over the slots fit their slots.
  if (
    all.length &&
    labelWidth(`[${all.length}]`) >
      Math.min(
        layout.slots.length ? layout.pitch : Infinity,
        layout.undatedSlots.length ? layout.undatedPitch : Infinity,
      )
  )
    wrong.push(`${at}: report numbers wider than their slots`);
  return wrong;
}

describe("dates", () => {
  it("formats one date and merged runs without claiming extra days", () => {
    expect(formatDay("2026-07-09")).toBe("9 Jul 2026");
    const day = (d: string) => dayOf(d)!;
    expect(dayRangeLabel(day("2026-09-02"), day("2026-09-02"))).toBe(
      "2 Sep 2026",
    );
    expect(dayRangeLabel(day("2026-09-02"), day("2026-09-03"))).toBe(
      "2–3 Sep 2026",
    );
    expect(dayRangeLabel(day("2026-08-28"), day("2026-09-03"))).toBe(
      "28 Aug – 3 Sep 2026",
    );
    expect(dayRangeLabel(day("2025-12-28"), day("2026-01-03"))).toBe(
      "28 Dec 2025 – 3 Jan 2026",
    );
    expect(dayOf(null)).toBeNull();
    expect(dayOf("Undated")).toBeNull();
  });
});

describe("datelineLayout", () => {
  it("is pure: the same card and width give the same layout", () => {
    const sol = card("gpt-5-6-sol");
    expect(datelineLayout(sol, { width: 1238 })).toEqual(
      datelineLayout(sol, { width: 1238 }),
    );
  });

  for (const width of WIDTHS)
    it(`never overprints a ruler label at ${width}px, on any of the 81 cards`, () => {
      expect(cards).toHaveLength(81);
      expect(cards.flatMap(([id, c]) => overprints(id, c, width))).toEqual([]);
    });

  // About 16,000 layouts: well under a second alone, with room for a
  // loaded machine running every suite at once.
  it(
    "never overprints at any width a card column takes, 288–1700px",
    { timeout: 30_000 },
    () => {
      const wrong: string[] = [];
      for (let width = 288; width <= 1700; width += 7)
        for (const [id, c] of cards) wrong.push(...overprints(id, c, width));
      expect(wrong).toEqual([]);
    },
  );

  it("merges Sol's 2 and 3 Sep reports into one '2–3 Sep 2026' label", () => {
    const sol = card("gpt-5-6-sol");
    // 1238/1174: a full-width dateline at 1440; 800: the cover's column
    // beside the numeral caption.
    for (const width of [1238, 1174, 800]) {
      const layout = datelineLayout(sol, { width });
      const merged = layout.labels.filter((l) => l.text === "2–3 Sep 2026");
      expect(merged, `at ${width}px`).toHaveLength(1);
      expect(merged[0].numbers).toEqual([3, 4, 5]);
      expect(layout.labels.map((l) => l.text)).toEqual([
        "9 Jul 2026",
        "12 Aug 2026",
        "2–3 Sep 2026",
        "10 Sep 2026",
      ]);
    }
  });

  // Narrower columns bring 10 Sep within the merge distance of the 2–3 Sep
  // label (the 1024px cover column is 627px): the one label then reads
  // "2–10 Sep 2026". Sep 2 and Sep 3 are never split, and a wider range
  // only ever comes from the spec's 56px rule, never from a guess.
  it("never splits Sol's 2 and 3 Sep reports, and widens their label only within 56px", () => {
    const sol = card("gpt-5-6-sol");
    for (let width = 288; width <= 1700; width += 7) {
      const layout = datelineLayout(sol, { width });
      const holding = layout.labels.filter((l) =>
        [3, 4, 5].some((n) => l.numbers.includes(n)),
      );
      expect(holding, `at ${width}px`).toHaveLength(1);
      expect(holding[0].numbers, `at ${width}px`).toEqual(
        expect.arrayContaining([3, 4, 5]),
      );
      if (layout.compact) continue;
      expect(holding[0].numbers, `at ${width}px`).not.toContain(2);
      const ticks = layout.ruler!.ticks;
      const sep = ticks.filter((t) => [3, 4, 5].some((n) => t.numbers.includes(n)));
      const tenth = ticks.find((t) => t.date === "2026-09-10")!;
      const centre = (sep[0].x + sep[sep.length - 1].x) / 2;
      const apart = tenth.x - centre >= DATELINE.mergeDistance;
      expect(holding[0].text, `at ${width}px`).toBe(
        apart ? "2–3 Sep 2026" : "2–10 Sep 2026",
      );
    }
  });

  it("keeps undated reports in the Undated bin, never on the ruler", () => {
    for (const [id, c] of cards)
      for (const width of WIDTHS) {
        const layout = datelineLayout(c, { width });
        const undated = c.sources.filter((s) => !s.dated).map((s) => s.number);
        expect(layout.undatedSlots.map((s) => s.number)).toEqual(undated);
        const onRuler = (layout.ruler?.ticks ?? []).flatMap((t) => t.numbers);
        for (const n of undated) expect(onRuler, id).not.toContain(n);
        for (const label of layout.labels)
          for (const n of label.numbers) expect(undated).not.toContain(n);
        if (undated.length) {
          expect(layout.bin!.label).toBe(`Undated · ${undated.length}`);
          for (const slot of layout.undatedSlots) {
            expect(slot.date).toBeNull();
            expect(slot.rulerX).toBeNull();
            expect(slot.x).toBeGreaterThan(layout.bin!.left);
            expect(slot.x).toBeLessThan(layout.bin!.left + layout.bin!.width);
          }
          if (layout.ruler)
            expect(layout.ruler.right).toBeLessThan(layout.bin!.left);
        }
      }
  });

  it("places Sol's slots in publication order, with a ◇ recorded release", () => {
    const layout = datelineLayout(card("gpt-5-6-sol"), { width: 1238 });
    expect(layout.slots.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(layout.undatedSlots.map((s) => s.number)).toEqual([7, 8, 9]);
    const xs = layout.slots.map((s) => s.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // Leaders never cross: slot order and ruler order agree.
    const rx = layout.slots.map((s) => s.rulerX!);
    expect([...rx].sort((a, b) => a - b)).toEqual(rx);
    expect(layout.release).toMatchObject({
      state: "recorded-unverified",
      date: "2026-07-09",
    });
    expect(layout.stackRows * layout.stackColumns).toBeGreaterThanOrEqual(40);
  });

  it("marks a verified release (◆) at its true date, even before any report", () => {
    const layout = datelineLayout(card("hy4-preview"), { width: 768 });
    expect(layout.release?.state).toBe("verified");
    expect(layout.release!.x).toBeLessThan(layout.slots[0].rulerX!);
    // Not established: no marker, and no report date stands in for it.
    const opus = datelineLayout(card("claude-opus-4-8"), { width: 768 });
    expect(opus.release).toBeNull();
  });

  it("collapses labels to report numbers on phones, with the dates listed", () => {
    const layout = datelineLayout(card("gpt-5-6-sol"), { width: 358 });
    expect(layout.compact).toBe(true);
    for (const label of layout.labels)
      expect(label.text).toMatch(/^\[\d+(–\d+)?\]$/);
    expect(layout.dateList.map((d) => d.text)).toEqual([
      "9 Jul 2026",
      "12 Aug 2026",
      "2 Sep 2026",
      "3 Sep 2026",
      "10 Sep 2026",
    ]);
    expect(layout.dateList[2].numbers).toEqual([3, 4]);
  });

  it("shares one slot x-scale between the cover and the Sources staircase", () => {
    const scale = datelineSlotScale(6, 3, 1238);
    const layout = datelineLayout(card("gpt-5-6-sol"), { width: 1238 });
    expect(layout.slots.map((s) => s.x)).toEqual(
      [0, 1, 2, 3, 4, 5].map(scale.datedX),
    );
    expect(layout.undatedSlots.map((s) => s.x)).toEqual(
      [0, 1, 2].map(scale.undatedX),
    );
  });
});

describe("familyLayout", () => {
  const shuffle = <T>(list: T[], seed: number) => {
    const copy = [...list];
    let s = seed;
    for (let i = copy.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      const j = Math.floor((s / 233280) * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  it("is deterministic whatever order the nodes and edges arrive in", () => {
    for (const [id, c] of cards) {
      const base = familyLayout(c.family.nodes, c.family.edges);
      for (const seed of [1, 7, 42])
        expect(
          familyLayout(
            shuffle(c.family.nodes, seed),
            shuffle(c.family.edges, seed + 3),
          ),
          id,
        ).toEqual(base);
    }
  });

  it("places V4.1 Flash's configurations right, in the rail column, and its lineage left", () => {
    const c = card("deepseek-v4-1-flash");
    const layout = familyLayout(c.family.nodes, c.family.edges);
    const columnOf = (id: string) =>
      layout.columns.find((col) => col.nodes.some((n) => n.id === id))!.index;
    const current = columnOf("deepseek-v4-1-flash");
    expect(layout.currentColumn).toBe(current);
    const harnesses = c.family.nodes.filter((n) =>
      n.id.startsWith("deepseek-v4-1-flash-harness-"),
    );
    expect(harnesses).toHaveLength(8);
    for (const h of harnesses) expect(columnOf(h.id)).toBe(current + 1);
    expect(layout.railColumn).toBe(current + 1);
    expect(columnOf("deepseek-v4-1-flash-base")).toBe(current - 1);
    expect(columnOf("deepseek-v4-flash")).toBe(current - 1);
    // The eight harnesses share one printed relation set.
    const rail = layout.columns[current + 1];
    expect(rail.groups).toHaveLength(1);
    expect(rail.groups[0].ids).toHaveLength(8);
    const harnessRoutes = layout.routes.filter(
      (r) => r.edge.relation === "harness-configuration-of",
    );
    expect(harnessRoutes).toHaveLength(8);
    for (const r of harnessRoutes) {
      expect(r.edge.basisLabel).toBe("Release registry");
      expect(r.stroke).toBe("solid");
    }
    expect(
      layout.routes
        .filter((r) => r.edge.relation === "pricing-reference")
        .every((r) => r.stroke === "dotted" && r.lane === 1),
    ).toBe(true);
  });

  it("prints every edge exactly once in the indented list", () => {
    for (const [id, c] of cards) {
      const layout = familyLayout(c.family.nodes, c.family.edges);
      const seen: string[] = [];
      const visit = (item: typeof layout.tree): number =>
        1 +
        item.edges.reduce(
          (n, e) => (seen.push(`${e.from}>${e.relation}>${e.to}`), n),
          0,
        ) +
        item.children.reduce((n, child) => n + visit(child), 0);
      const count = visit(layout.tree);
      expect(count, `${id}: every node in the list`).toBe(
        c.family.nodes.length,
      );
      expect(seen.sort(), id).toEqual(
        c.family.edges.map((e) => `${e.from}>${e.relation}>${e.to}`).sort(),
      );
    }
  });

  it("runs an edge that skips a column through a gap, never behind a node", () => {
    let skipping = 0;
    for (const [id, c] of cards) {
      const layout = familyLayout(c.family.nodes, c.family.edges);
      layout.routes.forEach((route, r) => {
        const span = route.toColumn - route.fromColumn;
        const step = Math.sign(span);
        const crossed = [];
        for (
          let col = route.fromColumn + step;
          col !== route.toColumn;
          col += step
        )
          crossed.push(col);
        // One pass in every column it crosses, in travel order.
        expect(
          route.via.map((v) => v.column),
          `${id}: route ${r}`,
        ).toEqual(Math.abs(span) >= 2 ? crossed : []);
        if (Math.abs(span) >= 2) skipping++;
        for (const v of route.via)
          expect(layout.columns[v.column].passes[v.pass].routes).toContain(r);
      });
      for (const column of layout.columns) {
        const indices = column.passes.map((p) => p.index);
        expect(
          [...indices].sort((a, b) => a - b),
          id,
        ).toEqual(indices);
        expect(new Set(indices).size, id).toBe(indices.length);
        for (const pass of column.passes) {
          expect(pass.index).toBeGreaterThanOrEqual(0);
          expect(pass.index).toBeLessThanOrEqual(column.nodes.length);
          // A printed group stays together.
          for (const group of column.groups) {
            const start = column.nodes.findIndex((n) => n.id === group.ids[0]);
            expect(
              pass.index <= start || pass.index >= start + group.ids.length,
              `${id}: a pass splits a group`,
            ).toBe(true);
          }
        }
      }
    }
    // The DeepSeek V4 family has them (V4 Flash 0731's alias to V4.1 Flash).
    expect(skipping).toBeGreaterThan(0);
    const c = card("deepseek-v4-flash");
    const layout = familyLayout(c.family.nodes, c.family.edges);
    const alias = layout.routes.find(
      (r) =>
        r.edge.from === "deepseek-v4-flash-0731" &&
        r.edge.to === "deepseek-v4-1-flash",
    )!;
    expect(alias.toColumn - alias.fromColumn).toBe(2);
    expect(alias.via).toHaveLength(1);
  });

  it("sends the right-hand column to the rail lane on every related card", () => {
    // Codex stands among its seven sibling harnesses, right of V4.1 Flash.
    const codex = card("deepseek-v4-1-flash-harness-codex");
    const layout = familyLayout(codex.family.nodes, codex.family.edges);
    expect(layout.railColumn).toBe(layout.currentColumn);
    expect(layout.columns[layout.railColumn!].nodes).toHaveLength(8);
    // Qwen3.8 Max stands alone right of its snapshot: it leaves the frame.
    const max = card("qwen3-8-max");
    const pair = familyLayout(max.family.nodes, max.family.edges);
    expect(pair.columns).toHaveLength(2);
    expect(pair.railColumn).toBe(pair.currentColumn);
    for (const [id, c] of cards) {
      const l = familyLayout(c.family.nodes, c.family.edges);
      expect(l.railColumn, id).toBe(
        l.isolated ? null : l.columns.length - 1,
      );
    }
  });

  it("marks a family without relations as isolated", () => {
    const c = card("gpt-6-astra");
    const layout = familyLayout(c.family.nodes, c.family.edges);
    expect(layout.isolated).toBe(true);
    expect(layout.columns).toHaveLength(1);
    expect(layout.railColumn).toBeNull();
  });
});
