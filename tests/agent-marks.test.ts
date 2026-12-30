import { describe, expect, it } from "vitest";
import { agentInks, pictureOf } from "../src/agents/pictures";
import { rehearse } from "../src/agents/play";
import { startSettings, tasks } from "../src/agents/routing";
import { mapHigh, mapPicture } from "../src/components/monitor/missionPictures";
import { Pen } from "../src/pulse/pen";
import { STRIDE } from "../src/pulse/sheet";

// The company marks on the two maps of the Agent monitor. An agent stands on
// a stop, and both have the mark of its model: drawn on both, the mark was a
// tangle of lines.

/** A pen that draws nothing and remembers the marks. */
class Spy extends Pen {
  marks: { maker: string; x: number; y: number; size: number }[] = [];
  constructor() {
    const still: unknown = new Proxy(() => {}, {
      get: (_, name) => (name === "width" ? 40 : still),
      apply: () => still,
      set: () => true,
    });
    super(still as CanvasRenderingContext2D);
  }
  override wide(text: string) {
    return text.length * 7;
  }
  override icon(maker: string, x: number, y: number, size: number, alpha = 1) {
    if (alpha > 0.01) this.marks.push({ maker, x: x + size / 2, y, size });
  }
}

const rooms = [
  { name: "a phone", w: 440, wide: false },
  { name: "a small phone", w: 320, wide: false },
  { name: "a wide screen", w: 1100, wide: true },
];
const maps = {
  Simple: (play: ReturnType<typeof rehearse>, w: number, wide: boolean) => {
    const at = { now: 0 };
    const hand = { at: () => at.now, going: () => true, waits: () => false };
    return { at, scene: pictureOf("map", play, { w, h: 560, wide }, hand) };
  },
  Everything: (play: ReturnType<typeof rehearse>, w: number, wide: boolean) => {
    const at = { now: 0 };
    const hand = { at: () => at.now, going: () => true, waits: () => false };
    const h = mapHigh(play.steps.length, wide);
    return { at, scene: mapPicture(play, { w, h, wide }, hand, () => null) };
  },
};

describe.each(Object.entries(maps))("The map under %s", (_, make) => {
  for (const task of tasks)
    it.each(rooms)(
      `never has one mark on another on $name: ${task.name}`,
      ({ w, wide }) => {
        const play = rehearse(task, startSettings());
        const { at, scene } = make(play, w, wide);
        let most = 0;
        for (let i = 0; i <= 600; i += 1) {
          at.now = i / 600;
          const pen = new Spy();
          scene.over!(pen, 1, 1, null);
          most = Math.max(most, pen.marks.length);
          for (const [k, a] of pen.marks.entries())
            for (const b of pen.marks.slice(k + 1))
              expect(
                Math.hypot(a.x - b.x, a.y - b.y),
                `${a.maker} on ${b.maker} at ${at.now}`,
              ).toBeGreaterThan(((a.size + b.size) / 2) * 0.9);
        }
        // Every step but the reader's own ends with one mark.
        expect(most).toBeGreaterThanOrEqual(
          play.steps.filter(({ model }) => model).length,
        );
      },
    );
});

it("lets an agent speak for the stop it stands on", () => {
  const play = rehearse(tasks[0], startSettings());
  const { at, scene } = maps.Simple(play, 440, false);
  const data = scene.sheet.data.slice();
  for (const step of play.steps) {
    if (!step.model) continue;
    at.now = (step.start + step.end) / 2 / play.total;
    scene.live!(0, data);
    // Marks 0 to 7 are the agents; from 24 on stand the stops.
    const i = play.steps.indexOf(step);
    expect(data[(24 + i) * STRIDE + 2]).toBe(0);
    expect(data[step.agent * STRIDE + 2]).toBeGreaterThan(8);
    expect(scene.tell(step.agent)).toMatchObject({
      title: step.title,
      maker: step.model.maker,
    });
  }
});

it("has a field dark enough for a white mark in every agent's colour", () => {
  const light = (hex: string) => {
    // As badge() mixes it: the ink over a facet at its brightest, then dark.
    const parts = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
    const [r, g, b] = parts
      .map((v) => (v * 0.8 + 0.2) * 0.73 + 0.27 * 0.03)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const ink of agentInks)
    expect(1.05 / (light(ink) + 0.05), ink).toBeGreaterThan(3);
});
