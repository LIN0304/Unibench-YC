import "./clock";
import { describe, expect, it } from "vitest";
import {
  checked,
  heaps,
  inFull,
  limits,
  proofCounts,
  proofs,
  reports,
  trails,
} from "../src/evidence/facts";
import { pictureOf } from "../src/evidence/pictures";
import type { SceneId } from "../src/evidence/pictures";
import { atlas, benchmarks } from "../src/lib/catalog";
import { isHeld } from "../src/lib/publicModels";
import { recent } from "../src/space/data";
import { ROOMS, cells, covering, outside, written } from "./written";

const scenes: SceneId[] = ["sure", "trail", "scores", "limits"];

describe("what the Evidence page counts", () => {
  it("every test of the catalog, once", () => {
    expect(checked).toHaveLength(benchmarks.length);
    expect(proofCounts.reduce((sum, n) => sum + n, 0)).toBe(benchmarks.length);
    proofs.forEach(({ id }, i) =>
      expect(proofCounts[i], id).toBe(
        benchmarks.filter((item) => item.verification_status === id).length,
      ),
    );
    const heaped = heaps.flatMap(({ marks }) => marks);
    expect(heaped).toHaveLength(benchmarks.length);
    expect(new Set(heaped).size).toBe(benchmarks.length);
    expect(reports).toBe(atlas.releases.length);
  });
  it("every limit the catalog states, in plain words and in its own", () => {
    expect(limits).toHaveLength(atlas.limitations.length);
    const own = limits.map(inFull);
    expect(own.every(Boolean)).toBe(true);
    expect(new Set(own).size).toBe(limits.length);
    for (const { line, short } of limits) {
      expect(line.split(" ").length, short).toBeLessThanOrEqual(18);
      expect(short.length, short).toBeLessThanOrEqual(24);
    }
  });
  it("follows only numbers of models anyone can use now", () => {
    expect(trails.length).toBeGreaterThan(5);
    for (const { model, test, value, stops } of trails) {
      expect(recent).toContain(model);
      expect(isHeld(model.name)).toBe(false);
      expect(value).toBe(`${Math.round(model.scores[test.id]![0])}%`);
      expect(stops).toHaveLength(5);
      expect(JSON.stringify(stops)).not.toMatch(/undefined|NaN/);
    }
  });
});

describe("the pictures of the Evidence page", () => {
  it.each(ROOMS)("stand inside a $name, no word on another", (room) => {
    for (const id of scenes)
      for (const trail of id === "trail" ? trails : trails.slice(0, 1)) {
        const picture = pictureOf(id, room, trail);
        const name = `${id} ${trail.model.name}`;
        expect(outside(picture, room), name).toEqual([]);
        expect(covering(written(picture)), name).toEqual([]);
      }
  });
  it("draw every test in the two that count them", () => {
    for (const id of ["sure", "scores"] as const) {
      const picture = pictureOf(id, ROOMS[0], trails[0]);
      const drawn = cells(picture.sheet);
      expect(drawn, id).toHaveLength(benchmarks.length);
      for (const { mark } of drawn)
        expect(picture.tell(mark)?.title, `${id} ${mark}`).toBeTruthy();
    }
  });
});
