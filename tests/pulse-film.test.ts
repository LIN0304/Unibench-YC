import "./clock";
import { describe, expect, it } from "vitest";
import { isFilm } from "../src/front/route";
import { openObservations } from "../src/lib/modelScores";
import { isHeld } from "../src/lib/publicModels";
import { pulseChapters } from "../src/lib/pulse";
import { withLive } from "../src/lib/sinceChatGPT";
import { HALF, beats, chapters } from "../src/pulse/beats";
import data from "../src/pulse/data.json";
import {
  LAST,
  LIMITS,
  POINTS,
  attacks,
  boxes,
  exams,
  filled,
  models,
  ranked,
  records,
  reports,
  results,
  taken,
  takers,
  tally,
  twice,
  versions,
  within,
} from "../src/pulse/film";
import { limitAt, routeOf } from "../src/pulse/proof";
import { buildScene } from "../src/pulse/scenes";
import type { Room, SceneId } from "../src/pulse/scenes";
import {
  MARKS,
  STRIDE,
  Sheet,
  between,
  clamp,
  poseOf,
} from "../src/pulse/sheet";
import type { Moment } from "../src/pulse/sheet";
import { pulseData } from "../src/pulse/source";
import { momentAt } from "../src/pulse/stage";

const choice = { exam: 0, refused: true, releases: withLive(undefined) };
const room = (w: number, h: number): Room => {
  const wide = w >= 900;
  const x = wide ? 468 : 20;
  return {
    ...{ w, h, wide },
    plot: { x, y: 156, w: w - x - (wide ? 48 : 20), h: h - 156 - 75 },
  };
};
/** A phone on its side: little height, the cards beside the picture. */
const SIDE: Room = {
  ...{ w: 844, h: 390, wide: false },
  plot: { x: 320, y: 58, w: 504, h: 278 },
};
const ROOMS = [room(320, 560), room(440, 800), room(1440, 900), SIDE];
/** "full" measures letters on a canvas, which only a browser has. */
const FLAT = [...new Set(beats.map(({ scene }) => scene))].filter(
  (scene) => scene !== "full",
) as SceneId[];

describe("the film's address", () => {
  const at = (href: string) => isFilm(new URL(href, "https://example.com"));
  it("is /pulse, and every link into Pulse studio still opens the studio", () => {
    expect(at("/pulse")).toBe(true);
    expect(at("/pulse/")).toBe(true);
    expect(at("/pulse#time")).toBe(true);
    for (const href of [
      "/",
      "/dashboard",
      "/pulse/studio",
      "/pulse#v=4&act=compare",
      "/pulse?view=models",
    ])
      expect(at(href), href).toBe(false);
  });
});

describe("the film's facts", () => {
  it("are the records' own, oldest first, and none is held back", () => {
    expect(data).toEqual(JSON.parse(JSON.stringify(pulseData)));
    expect(models.filter(({ name }) => isHeld(name))).toEqual([]);
    models.slice(1).forEach(({ day }, i) => {
      expect(day).toBeGreaterThanOrEqual(models[i].day);
    });
    expect(results.length).toBeLessThanOrEqual(MARKS);
  });
  it("give every point to the first model that reached it", () => {
    expect(takers).toHaveLength(exams.length * POINTS);
    expect(tally.reduce((sum, n) => sum + n)).toBe(taken(LAST));
    takers.forEach((model, i) => {
      const [exam, point] = [Math.floor(i / POINTS), i % POINTS];
      const reached = models.filter(
        ({ scores }) => Math.round(scores[exam] ?? -1) > point,
      );
      expect(model).toBe(reached[0] ?? null);
    });
    records.forEach((list) =>
      list.slice(1).forEach(({ score }, i) => {
        expect(score).toBeGreaterThan(list[i].score);
      }),
    );
  });
});

describe("how we know", () => {
  it("counts every box of every open report once", () => {
    const numbers = openObservations.filter(({ value }) => value !== null);
    expect(boxes).toHaveLength(openObservations.length);
    expect(filled).toBe(numbers.length);
    expect(boxes.filter((box) => box.filled)).toHaveLength(filled);
    expect(boxes.length).toBeLessThanOrEqual(MARKS);
    expect(reports).toHaveLength(
      new Set(openObservations.map(({ sourceId }) => sourceId)).size,
    );
    for (const { url } of reports) expect(url).toMatch(/^https:\/\//);
  });
  it("names only models anyone can use", () => {
    const names = [...twice.rows, ...versions.rows, ...attacks.rows].map(
      ({ name }) => name,
    );
    expect(names.filter((name) => isHeld(name))).toEqual([]);
    expect(reports.filter(({ name }) => isHeld(name))).toEqual([]);
  });
  it("shows results that did change, and tests in the order of their scores", () => {
    for (const { was, now } of twice.rows) expect(now).not.toBe(was);
    for (const version of [0, 1])
      ranked(version)
        .slice(1)
        .forEach(({ values }, i) =>
          expect(values[version]).toBeLessThanOrEqual(
            ranked(version)[i].values[version],
          ),
        );
  });
  it("lets every model stay at the first limit and few at the last", () => {
    expect([limitAt(0), limitAt(1)]).toEqual([...LIMITS]);
    expect(within(LIMITS[0])).toBe(attacks.rows.length);
    expect(within(LIMITS[1])).toBeGreaterThan(0);
    expect(within(LIMITS[1])).toBeLessThan(4);
  });
  it("sends the work back once when the check says no, and never past it", () => {
    for (const refused of [true, false]) {
      const route = routeOf(refused);
      expect(route.at(-2)).toBe(4);
      expect(route.at(-1)).toBe(5);
      expect(route.filter((at) => at === 4)).toHaveLength(refused ? 2 : 1);
    }
  });
  it("leads from each of the eight chapters into its full version", () => {
    const acts = beats.flatMap(({ chapter }) => chapter?.act ?? []);
    expect(acts).toEqual(pulseChapters.map(({ id }) => id));
    expect(beats.slice(0, HALF).every(({ chapter }) => !chapter)).toBe(true);
  });
});

describe("the film's words", () => {
  it("say every number, whatever is chosen", () => {
    exams.forEach((_, exam) => {
      const own = { ...choice, exam, refused: exam % 2 === 0 };
      for (const beat of beats.slice(1)) {
        const all = [
          typeof beat.title === "string" ? beat.title : beat.title(own),
          beat.head!(own),
          beat.body!(own),
          beat.note ?? "",
        ].join(" ");
        expect(all, beat.id).not.toMatch(
          /undefined|NaN|null|Infinity|\b1 months/,
        );
        expect(all, beat.id).not.toMatch(/  |\.\.|,\./);
      }
    });
  });
  it("name a part for every stretch of it", () => {
    expect(chapters.every(({ at }) => at >= 0)).toBe(true);
    expect(chapters.map(({ at }) => at)).toEqual(
      [...chapters.map(({ at }) => at)].sort((a, b) => a - b),
    );
  });
});

describe("the scroll", () => {
  const high = 800;
  let y = 0;
  const starts = beats.map(({ long }, i) => {
    const start = i ? y - high : 0;
    y += (long ?? (i ? 1.45 : 1.15)) * high;
    return start;
  });
  it("is the clock: no beat is skipped and no clock runs back", () => {
    let last = { beat: 0, clock: -1 };
    const seen = new Set<number>();
    for (let at = 0; at < y; at += 10) {
      const now = momentAt(starts, high, at);
      seen.add(now.beat);
      expect(now.beat).toBeGreaterThanOrEqual(last.beat);
      if (now.beat === last.beat)
        expect(now.clock).toBeGreaterThanOrEqual(last.clock);
      last = now;
    }
    expect(seen.size).toBe(beats.length);
  });
  it("brings each scene to rest before the next begins", () => {
    starts.slice(1).forEach((next, i) => {
      const end = momentAt(starts, high, next - 1);
      expect(end.beat).toBe(i);
      expect(end.t).toBe(1);
      expect(end.clock).toBeCloseTo(beats[i].clock[1], 5);
    });
  });
});

describe("the marks", () => {
  const still: Moment = {
    ...{ t: 0, clockA: 1, clockB: 1, turnA: 0.1, turnB: 0.1 },
    ...{ phase: 0, lean: 0, dive: false },
  };
  it("stand inside the picture in every scene, on every screen", () => {
    for (const one of ROOMS)
      for (const id of FLAT) {
        const { sheet } = buildScene(id, one, choice);
        let n = 0;
        for (let i = 0; i < MARKS; i += 1) {
          if (!sheet.has(i)) continue;
          n += 1;
          // The two landscapes run out of the window on purpose.
          if (id === "hero" || id === "field") continue;
          const [x, y, r] = sheet.data.subarray(i * STRIDE);
          const where = `${id} at ${one.w}: ${i}`;
          expect(x - r, where).toBeGreaterThanOrEqual(0);
          expect(x + r, where).toBeLessThanOrEqual(one.w);
          expect(y - r, where).toBeGreaterThanOrEqual(one.plot.y - 46);
          expect(y + r, where).toBeLessThanOrEqual(one.plot.y + one.plot.h + 2);
          expect(r, where).toBeGreaterThan(1);
        }
        const whole: Partial<Record<SceneId, number>> = {
          ...{ hero: results.length, wall: results.length },
          ...{ ten: results.length, one: exams.length },
          ...{ blocks: exams.length * POINTS, who: taken() },
          since: choice.releases.length,
          ...{ field: boxes.length, origins: boxes.length },
          absence: boxes.length,
        };
        expect(n, id).toBe(whole[id] ?? n);
        expect(n, id).toBeGreaterThan(5);
      }
  });
  it("leave one scene's place and arrive at the next one's", () => {
    const [a, b] = [new Sheet(), new Sheet()];
    a.put(0, { x: 10, y: 20, r: 4, on: [1, 2, 3] });
    b.put(0, { x: 110, y: 220, r: 8, on: [4, 5, 6] });
    a.put(1, { x: 50, y: 50, r: 5, on: [7, 8, 9] });
    a.gone.set(1, { x: 50, y: 900, r: 5 });
    const ends = between(a, b);
    const at = (i: number, t: number) => poseOf(i, ...ends, { ...still, t });
    expect(at(0, 0)).toMatchObject({ x: 10, y: 20, r: 4, alpha: 1 });
    expect(at(0, 1)).toMatchObject({ x: 110, y: 220, r: 8, alpha: 1 });
    // One the next scene has no place for falls where it was told, unseen.
    expect(at(1, 1)).toMatchObject({ y: 900, alpha: 0 });
    for (let t = 0; t <= 1; t += 0.05) {
      const { r } = at(0, clamp(t));
      expect(r).toBeGreaterThanOrEqual(4);
      expect(r).toBeLessThanOrEqual(8);
    }
  });
});
