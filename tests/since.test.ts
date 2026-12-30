import { describe, expect, it } from "vitest";
import type { LiveModel } from "../src/lib/liveModels";
import { isHeld } from "../src/lib/publicModels";
import {
  FIRST_DAY,
  baseOf,
  dayOf,
  onceEach,
  releases,
  sizeless,
  surveyedThrough,
  withLive,
} from "../src/lib/sinceChatGPT";
import type { Release } from "../src/lib/sinceChatGPT";
import { spiral } from "../src/lib/spiral";
import { BIGGEST, DIAL, arrange, paperOf, roundOf } from "../src/since/hive";
import { daysWord, monthsOf, pacesOf, yearsOf } from "../src/since/speed";

const out = (name: string, date: string, maker = "Lab"): Release => ({
  ...{ name, maker, date, day: dayOf(date), source: "" },
});
const names = (list: Release[]) => list.map(({ name }) => name);

describe("the models since ChatGPT", () => {
  it("begin with ChatGPT and stand in order", () => {
    expect(releases[0]).toMatchObject({
      ...{ name: "ChatGPT (GPT-3.5)", maker: "OpenAI", date: FIRST_DAY },
    });
    const days = releases.map(({ day }) => day);
    expect([...days].sort((a, b) => a - b)).toEqual(days);
    expect(releases.length).toBeGreaterThan(300);
  });

  it("have no model that is not open to the public", () => {
    expect(releases.filter(({ name }) => isHeld(name))).toEqual([]);
    expect(names(releases).join()).not.toMatch(/GPT-Ada|Mythos|Titanium/i);
  });

  it("are counted once each: counting them again changes nothing", () => {
    expect(names(onceEach(releases))).toEqual(names(releases));
    const keys = releases.map(
      ({ maker, name, date }) => `${maker}/${baseOf(name, maker)}/${date}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("what counts as one release", () => {
  it("is all the sizes that came out together, on the first day", () => {
    const [one, ...more] = onceEach([
      out("Nova 7B", "2024-03-05"),
      out("Nova 70B", "2024-03-01"),
    ]);
    expect(more).toEqual([]);
    expect(one).toMatchObject({ name: "Nova", date: "2024-03-01" });
    // A new size a year later is news again.
    expect(
      onceEach([out("Nova 7B", "2024-03-01"), out("Nova 400B", "2025-03-01")]),
    ).toHaveLength(2);
  });

  it("is a preview and the finished model, under the finished name", () => {
    expect(
      onceEach([
        out("Nova 2 Preview", "2024-05-01"),
        out("Nova 2", "2024-06-01"),
      ]),
    ).toMatchObject([{ name: "Nova 2", date: "2024-05-01" }]);
  });

  it("is never two versions, two makers or a model from before ChatGPT", () => {
    expect(
      names(
        onceEach([
          out("Nova 2", "2024-05-01"),
          out("Nova 2.1", "2024-05-02"),
          out("Nova 2", "2024-05-03", "Other"),
          out("Nova 0", "2022-11-29"),
        ]),
      ),
    ).toEqual(["Nova 2", "Nova 2.1", "Nova 2"]);
  });

  it("keeps the number that is a version and drops the one that is a size", () => {
    expect(sizeless("Qwen3-235B-A22B")).toBe("Qwen3");
    expect(sizeless("Mixtral 8x7B")).toBe("Mixtral");
    expect(sizeless("GPT-4.1 mini")).toBe("GPT-4.1 mini");
  });
});

describe("the live list", () => {
  const live = (name: string, since: string, more = {}): LiveModel =>
    ({
      ...{ id: `openai/${name}`, name, company: "OpenAI", since },
      ...{ url: "https://openrouter.ai/x", from: ["openrouter"] },
      ...more,
    }) as LiveModel;
  const later = "2099-01-05";

  it("adds what came after our survey, once, and says it is live", () => {
    const now = withLive([
      live("GPT-99", later),
      live("GPT-99 Preview", later),
    ]);
    expect(now).toHaveLength(releases.length + 1);
    expect(now.at(-1)).toMatchObject({ name: "GPT-99", live: true });
  });

  it("adds nothing we surveyed, nobody we never followed, nothing held back", () => {
    for (const model of [
      live("GPT-Old", surveyedThrough),
      live("Tiny One", later, { company: "Nobody We Know" }),
      live("GPT-Ada", later, { from: ["models.dev"] }),
    ])
      expect(withLive([model]), model.name).toHaveLength(releases.length);
    expect(withLive(undefined)).toBe(releases);
  });
});

describe("the hive", () => {
  it("grows from the middle and never sets two cells on one place", () => {
    const places = spiral(400);
    expect(places[0]).toEqual([0, 0]);
    const far = places.map(([x, y]) => Math.hypot(x, y));
    // Seven cells and a ring of six around the first one, all touching.
    for (const d of far.slice(1, 7)) expect(d).toBeCloseTo(Math.sqrt(3));
    for (let i = 0; i < places.length; i += 1)
      for (let j = 0; j < i; j += 1)
        expect(
          Math.hypot(places[i][0] - places[j][0], places[i][1] - places[j][1]),
        ).toBeGreaterThan(1.73);
  });

  it("fits the width it is given, with one hive or twelve", () => {
    const group = (count: number, label = "Lab") => ({ label, count });
    const twelve = [60, 40, 30, 20, 12, 9, 7, 5, 3, 2, 1, 1].map((n) =>
      group(n),
    );
    for (const width of [340, 720, 1100])
      for (const groups of [[group(releases.length)], [group(1)], twelve]) {
        const { size, cells, height, labels } = arrange(groups, width, 640);
        expect(size).toBeGreaterThan(2);
        expect(size).toBeLessThanOrEqual(BIGGEST);
        expect(cells.map((list) => list.length)).toEqual(
          groups.map(({ count }) => count),
        );
        for (const [x, y] of cells.flat()) {
          expect(x - size).toBeGreaterThanOrEqual(-0.5);
          expect(x + size).toBeLessThanOrEqual(width + 0.5);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(height + 0.5);
        }
        expect(labels).toHaveLength(groups.length > 1 ? groups.length : 0);
      }
  });
});

describe("the dial of years", () => {
  const yearly = (counts: number[]) => ({
    label: "",
    count: counts.reduce((sum, n) => sum + n, 0),
    years: counts.map((count, i) => ({ text: String(2022 + i), count })),
  });
  const real = [...new Set(releases.map(({ date }) => date.slice(0, 4)))].map(
    (year) => releases.filter(({ date }) => date.startsWith(year)).length,
  );
  const cases = [real, [...real, 1], [...real, 40], [0, 1, 0, 90], [5, 30, 60]];

  it("gives every model one place of its own, and each year a whole ring", () => {
    for (const counts of cases)
      for (const width of [300, 424, 820]) {
        const { cells, size, height, names } = arrange(
          [yearly(counts)],
          width,
          width * 1.12,
        );
        const [all] = cells;
        expect(all).toHaveLength(counts.reduce((sum, n) => sum + n, 0));
        expect(new Set(all.map((at) => at.map(Math.round).join())).size).toBe(
          all.length,
        );
        const [mx, my] = [width / 2, height / 2];
        let from = 0;
        let edge = -1;
        for (const count of counts) {
          const ring = all.slice(from, from + count);
          from += count;
          if (!count) continue;
          // Clockwise from the top, and outside the year before.
          const turns = ring.map(([x, y]) =>
            Number(roundOf(x - mx, y - my).toFixed(6)),
          );
          if (edge >= 0)
            expect([...turns].sort((a, b) => a - b)).toEqual(turns);
          const steps = ring.map(([x, y]) => {
            const [u, v] = [Math.abs(x - mx) / size, Math.abs(y - my) / size];
            const column = u / 1.5;
            return Math.round(
              Math.max(column, v / (Math.sqrt(3) * 0.92) + column / 2),
            );
          });
          expect(Math.min(...steps)).toBeGreaterThan(edge);
          edge = Math.max(...steps) + (edge < 0 ? 0 : 1);
          for (const [x, y] of ring) {
            expect(x - size).toBeGreaterThanOrEqual(0);
            expect(x + size).toBeLessThanOrEqual(width);
            expect(y - size).toBeGreaterThanOrEqual(0);
            expect(y + size).toBeLessThanOrEqual(height);
          }
        }
        // No cell stands on a year's name.
        for (const name of names)
          for (const [x, y] of all)
            expect(
              Math.abs(x - name.x) > 15 + size / 2 ||
                Math.abs(y - name.y) > size * 0.8,
            ).toBe(true);
      }
  });

  it("is for many models; a few stand close together", () => {
    expect(releases.length).toBeGreaterThan(DIAL);
    const { names } = arrange([{ label: "", count: 40 }], 400, 448);
    expect(names).toEqual([]);
  });
});

describe("the paper behind the hive", () => {
  it("is the lattice the cells stand on, cell for cell", () => {
    const count = releases.length;
    const [width, height] = [400, 448];
    const { size, cells } = arrange([{ label: "", count }], width, height);
    const paper = paperOf(cells[0][0], size, width, height);
    for (const [x, y] of cells[0])
      expect(paper.some((at) => Math.hypot(at.x - x, at.y - y) < 0.01)).toBe(
        true,
      );
  });
});

describe("how fast they come out", () => {
  const now = dayOf("2026-12-29");
  const list = releases.filter(({ day }) => day <= now);
  it("gives every model its month, and every month its place", () => {
    const months = monthsOf(list, now);
    expect(months[0].id).toBe("2022-11");
    expect(months.at(-1)!.id).toBe("2026-12");
    expect(months).toHaveLength(50);
    expect(months.reduce((sum, { models }) => sum + models.length, 0)).toBe(
      list.length,
    );
  });
  it("counts the days between two models, of this year only so far", () => {
    const years = yearsOf(list, now);
    expect(years.map(({ year }) => year)).toEqual([2023, 2024, 2025, 2026]);
    expect(years[1].days).toBe(366);
    expect(years[3].days).toBe(363);
    for (const { count, days, every } of years)
      expect(every).toBeCloseTo(days / count);
    // Each year is faster than the one before.
    for (let i = 1; i < years.length; i += 1)
      expect(years[i].every).toBeLessThan(years[i - 1].every);
    expect([1.79, 12.97, 5, 9.96].map(daysWord)).toEqual([
      ...["1.8", "13", "5", "10"],
    ]);
  });
  it("ranks companies by the last twelve months", () => {
    const paces = pacesOf(list, now);
    const counts = paces.map(({ count }) => count);
    expect([...counts].sort((a, b) => b - a)).toEqual(counts);
    for (const { at, count } of paces) {
      expect(at).toHaveLength(count);
      expect(Math.min(...at)).toBeGreaterThan(0);
      expect(Math.max(...at)).toBeLessThanOrEqual(1);
    }
  });
});
