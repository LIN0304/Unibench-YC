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
import { BIGGEST, arrange } from "../src/since/hive";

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
    const group = (n: number, label = "Lab") => ({
      ...{
        label,
        rings: Array.from({ length: n }, (_, i) => ((i * 4) / n) | 0),
      },
    });
    const twelve = [60, 40, 30, 20, 12, 9, 7, 5, 3, 2, 1, 1].map((n) =>
      group(n),
    );
    for (const width of [340, 720, 1100])
      for (const groups of [[group(releases.length)], [group(1)], twelve]) {
        const { size, cells, height, labels } = arrange(groups, width, 640);
        expect(size).toBeGreaterThan(2);
        expect(size).toBeLessThanOrEqual(BIGGEST);
        expect(cells.map((list) => list.length)).toEqual(
          groups.map(({ rings }) => rings.length),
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
