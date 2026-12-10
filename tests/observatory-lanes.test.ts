import { describe, expect, it } from "vitest";
import { benchmarks } from "../src/lib/catalog";
import { domains } from "../src/data/ontology";
import {
  MATRIX_EDGE,
  MATRIX_NAME_GAP,
  MATRIX_NAME_LANE,
  MATRIX_NAME_PITCH,
  MATRIX_NAME_X,
  MATRIX_RIGHT_X,
  MATRIX_ROWS_SPAN,
  OBSERVATORY_GROUND,
  UNRESOLVED_INK,
  alphaFloor,
  anchorIndex,
  buildObservatoryLayout,
  canvasView,
  contrastRatio,
  cubicBezier,
  emptyCountWord,
  exactCountLabel,
  fitView,
  leaderStrength,
  matrixFitScale,
  matrixTableView,
  matrixTableWidth,
  matrixZoomFloor,
  mixOver,
  nearestLaneSide,
  nextLaneSide,
  parseCubicBezier,
  parseHex,
  placeInLane,
  projectInView,
  projectObservatoryPoint,
  restingPitch,
  scrollingMatrixView,
} from "../src/lib/observatory";

const layout = buildObservatoryLayout(benchmarks);

describe("observatory palette, labels and lanes", () => {
  it("draws every capability in its ontology colour and unresolved records in the catalog's ink", () => {
    for (const group of layout.groups) {
      const domain = domains.find((d) => d.id === group.id);
      expect(group.color).toBe(domain ? domain.color : UNRESOLVED_INK);
    }
    for (const node of layout.nodes)
      expect(node.color).toBe(
        layout.groups.find((g) => g.id === node.domain)!.color,
      );
  });
  it("states exact counts without lower bounds or padding", () => {
    expect(exactCountLabel("Coding", 91)).toBe("Coding · 91");
    expect(exactCountLabel("Efficiency", 0)).toBe("Efficiency · none");
    expect(exactCountLabel("All", 1527)).toBe("All · 1,527");
    for (const group of layout.groups) {
      const text = exactCountLabel(group.label, group.count);
      expect(text).not.toMatch(/\+|\b0\d/);
    }
  });
  it("keeps the two absences apart: none in the catalog, none in view", () => {
    expect(emptyCountWord(0)).toBe("none");
    expect(emptyCountWord(71)).toBe("none in view");
    expect(exactCountLabel("Agents", 0, emptyCountWord(71))).toBe(
      "Agents · none in view",
    );
    expect(exactCountLabel("Efficiency", 0, emptyCountWord(0))).toBe(
      "Efficiency · none",
    );
    // A count is printed as a count whatever the empty word.
    expect(exactCountLabel("Coding", 91, emptyCountWord(91))).toBe(
      "Coding · 91",
    );
  });
  it("switches a label's lane only behind the sphere's centre and past 8% of the stage", () => {
    expect(nextLaneSide(undefined, 100, 1, 500, 1000)).toBe("left");
    expect(nextLaneSide(undefined, 900, -1, 500, 1000)).toBe("right");
    // In front: never switches, however far it travels.
    expect(nextLaneSide("left", 990, 0.5, 500, 1000)).toBe("left");
    // Behind but inside the 8% band: holds.
    expect(nextLaneSide("left", 579, -0.4, 500, 1000)).toBe("left");
    // Behind and past the band: switches.
    expect(nextLaneSide("left", 581, -0.4, 500, 1000)).toBe("right");
    expect(nextLaneSide("right", 419, -0.01, 500, 1000)).toBe("left");
    expect(nextLaneSide("right", 419, 0, 500, 1000)).toBe("right");
  });
  it("places lane labels in order, 18px apart, inside the lane, continuously", () => {
    const items = [
      { key: "a", y: 100, h: 16 },
      { key: "b", y: 105, h: 16 },
      { key: "c", y: 300, h: 16 },
      { key: "d", y: 20, h: 16 },
    ];
    const placed = placeInLane(items, 40, 400);
    const ys = ["d", "a", "b", "c"].map((k) => placed.get(k)!);
    for (let i = 1; i < ys.length; i += 1)
      expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(18 - 1e-9);
    expect(ys[0] - 8).toBeGreaterThanOrEqual(40);
    // A crowded pair centres on its wanted mean.
    expect((placed.get("a")! + placed.get("b")!) / 2).toBeCloseTo(102.5);
    expect(placed.get("c")).toBe(300);
    // Clamped at the bottom, a stack stays ordered and apart.
    const low = placeInLane(
      Array.from({ length: 6 }, (_, i) => ({
        key: i,
        y: 395,
        h: i === 2 ? 34 : 16,
      })),
      40,
      400,
    );
    const lows = [...low.values()].sort((x, y) => x - y);
    expect(Math.max(...lows) + 8).toBeLessThanOrEqual(400 + 1e-9);
    // Continuity: a small change in wanted y moves labels by at most that much.
    const before = placeInLane(items, 40, 400);
    const after = placeInLane(
      items.map((i) => (i.key === "b" ? { ...i, y: 105.5 } : i)),
      40,
      400,
    );
    for (const key of ["a", "b", "c", "d"])
      expect(Math.abs(after.get(key)! - before.get(key)!)).toBeLessThanOrEqual(
        0.5 + 1e-9,
      );
  });
  it("keeps every point in view at or above 3:1 on the field's ground", () => {
    const ground = parseHex(OBSERVATORY_GROUND);
    for (const group of layout.groups) {
      const floor = alphaFloor(group.color);
      expect(
        contrastRatio(mixOver(group.color, OBSERVATORY_GROUND, floor), ground),
      ).toBeGreaterThanOrEqual(3);
      if (floor > 0.01)
        expect(
          contrastRatio(
            mixOver(group.color, OBSERVATORY_GROUND, floor - 0.01),
            ground,
          ),
        ).toBeLessThan(3.1);
    }
  });
  it("fits every turning layout inside its field over a whole turn, and keeps the matrix on the canvas projection", () => {
    const field = { x: 132, y: 47, w: 620, h: 491 };
    for (const mode of ["atlas", "helix", "evidence"] as const) {
      const view = fitView(layout.extents[mode], field);
      for (let step = 0; step < 72; step += 1)
        for (const node of layout.nodes) {
          const p = projectInView(
            node.positions[mode],
            (step / 72) * Math.PI * 2,
            restingPitch[mode],
            view,
            1,
            mode === "evidence" ? 0 : 1,
          );
          expect(p.x).toBeGreaterThan(field.x);
          expect(p.x).toBeLessThan(field.x + field.w);
          expect(p.y).toBeGreaterThan(field.y);
          expect(p.y).toBeLessThan(field.y + field.h);
        }
    }
    const node = layout.nodes.find((n) => n.id === "B0527")!;
    const a = projectInView(node.positions.matrix, 0, 0, canvasView(884, 600));
    const b = projectObservatoryPoint(node.positions.matrix, 0, 0, 884, 600);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
  }, 60_000);
  it("evaluates the standard ease without overshoot", () => {
    const ease = parseCubicBezier("cubic-bezier(0.2, 0, 0, 1)");
    let last = 0;
    for (let i = 0; i <= 100; i += 1) {
      const v = ease(i / 100);
      expect(v).toBeGreaterThanOrEqual(last - 1e-9);
      expect(v).toBeLessThanOrEqual(1);
      last = v;
    }
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 3);
    expect(parseCubicBezier("ease")(0.5)).toBeCloseTo(ease(0.5), 9);
  });
  it("puts the selected name in the nearer lane, in front or behind, past a 4px dead band", () => {
    expect(nearestLaneSide(undefined, 499, 500, 4)).toBe("left");
    expect(nearestLaneSide(undefined, 501, 500, 4)).toBe("right");
    // No behind-only rule: a point in front on the right takes the right lane.
    expect(nearestLaneSide("left", 505, 500, 4)).toBe("right");
    expect(nearestLaneSide("right", 495, 500, 4)).toBe("left");
    // Inside the dead band the name holds its lane.
    expect(nearestLaneSide("left", 503, 500, 4)).toBe("left");
    expect(nearestLaneSide("right", 497, 500, 4)).toBe("right");
  });
  it("draws a leader at 40% in front and 15% behind, and at 15% once it crosses the field", () => {
    // In front, on its own lane's side: full leader strength.
    expect(leaderStrength(0.5, 300, "left", 500, 1000)).toBeCloseTo(0.4, 9);
    // Behind: 15%.
    expect(leaderStrength(-0.5, 300, "left", 500, 1000)).toBeCloseTo(0.15, 9);
    // In front but past the centre, away from its lane by 8% of the stage:
    // the back strength, from either lane.
    expect(leaderStrength(0.5, 581, "left", 500, 1000)).toBeCloseTo(0.15, 9);
    expect(leaderStrength(0.5, 419, "right", 500, 1000)).toBeCloseTo(0.15, 9);
    // The step is continuous and never rises as the anchor travels away.
    let last = Infinity;
    for (let x = 400; x <= 700; x += 1) {
      const value = leaderStrength(0.5, x, "left", 500, 1000);
      expect(value).toBeLessThanOrEqual(last + 1e-12);
      expect(value).toBeGreaterThanOrEqual(0.15 - 1e-12);
      expect(value).toBeLessThanOrEqual(0.4 + 1e-12);
      last = value;
    }
  });
  it("starts a scrolling phone matrix one lane in, so its scroll ends with the last column", () => {
    const width = 440;
    const height = 440;
    const view = scrollingMatrixView(width, height);
    expect(view.scale).toBeCloseTo(canvasView(width, height).scale, 9);
    // Every row's label anchor sits on the lane's edge.
    for (const group of layout.groups)
      expect(projectInView(group.positions.matrix, 0, 0, view).x).toBeCloseTo(
        132,
        6,
      );
    // Every record lies right of the lane and inside the canvas, with the
    // last column near its right edge (no long run of empty ground).
    const xs = layout.nodes.map(
      (node) => projectInView(node.positions.matrix, 0, 0, view).x,
    );
    expect(Math.min(...xs)).toBeGreaterThan(132 + 30);
    expect(Math.max(...xs)).toBeLessThan(width - 6);
    expect(width - Math.max(...xs)).toBeLessThan(24);
  });
  it("keeps the matrix's name lane at every width, centred once the stage has room", () => {
    const xs = (width: number, height: number) => {
      const view = scrollingMatrixView(width, height, MATRIX_NAME_LANE);
      return {
        view,
        anchors: layout.groups.map(
          (group) => projectInView(group.positions.matrix, 0, 0, view).x,
        ),
        records: layout.nodes.map(
          (node) => projectInView(node.positions.matrix, 0, 0, view).x,
        ),
      };
    };
    // A phone's canvas (460px): the anchors sit on the name lane's edge, the
    // first column far enough in for "Professional · none in view" (151px)
    // with 12px to spare, and the scroll ends with the last column.
    const phone = xs(460, 440);
    for (const x of phone.anchors) expect(x).toBeCloseTo(MATRIX_NAME_LANE, 6);
    expect(Math.min(...phone.records) - 18 - 151).toBeGreaterThanOrEqual(12);
    expect(460 - Math.max(...phone.records)).toBeGreaterThan(6);
    expect(460 - Math.max(...phone.records)).toBeLessThan(24);
    // A mid-width stage that does not scroll keeps the lane (the names never
    // pass the left edge), and a wide one is the canvas-wide view itself.
    for (const width of [526, 606]) {
      const mid = xs(width, 440);
      expect(Math.min(...mid.anchors)).toBeGreaterThanOrEqual(
        MATRIX_NAME_LANE - 1e-9,
      );
      expect(Math.max(...mid.records)).toBeLessThan(width);
    }
    expect(xs(882, 600).view).toEqual(canvasView(882, 600));
    expect(xs(1169, 734).view).toEqual(canvasView(1169, 734));
  });
  it("anchors each group's leader on one of its own points, nearest its centroid", () => {
    for (const mode of ["atlas", "helix"] as const) {
      const positions = layout.nodes.map((node) => node.positions[mode]);
      for (const group of layout.groups) {
        const members = layout.nodes
          .map((node, index) => (node.domain === group.id ? index : -1))
          .filter((index) => index >= 0);
        const anchor = anchorIndex(positions, members);
        if (!members.length) {
          expect(anchor).toBe(-1);
          continue;
        }
        expect(members).toContain(anchor);
        const centre = [0, 1, 2].map(
          (axis) =>
            members.reduce((sum, i) => sum + positions[i][axis], 0) /
            members.length,
        );
        const distance = (i: number) =>
          Math.hypot(...positions[i].map((v, axis) => v - centre[axis]));
        for (const index of members)
          expect(distance(anchor)).toBeLessThanOrEqual(distance(index) + 1e-12);
      }
    }
  });
  it("lays the matrix out as a table: names and columns one block, 12px in when it scrolls, centred when it fits", () => {
    const scale = 0.37 * 440;
    const xAt = (view: ReturnType<typeof matrixTableView>, x: number) =>
      projectInView([x, 0, 0], 0, 0, view).x;
    const records = (view: ReturnType<typeof matrixTableView>) =>
      layout.nodes.map(
        (node) => projectInView(node.positions.matrix, 0, 0, view).x,
      );
    // A phone: the canvas is exactly the block's width, the widest name
    // (97px, "Professional · 40") starts 12px in, and the scroll ends with
    // the last column.
    const names = 97;
    const width = matrixTableWidth(scale, names);
    const phone = matrixTableView(
      { x: 0, y: 0, w: width, h: 440 },
      scale,
      names,
    );
    expect(xAt(phone, MATRIX_NAME_X) - MATRIX_NAME_GAP - names).toBeCloseTo(
      MATRIX_EDGE,
      9,
    );
    expect(xAt(phone, MATRIX_RIGHT_X)).toBeCloseTo(width - MATRIX_EDGE, 9);
    expect(Math.min(...records(phone))).toBeGreaterThan(
      xAt(phone, MATRIX_NAME_X),
    );
    expect(width - Math.max(...records(phone))).toBeGreaterThan(MATRIX_EDGE);
    expect(width - Math.max(...records(phone))).toBeLessThanOrEqual(24);
    // A narrower stage than the block: the block still starts 12px in (it
    // scrolls), never further left.
    const narrow = matrixTableView(
      { x: 0, y: 0, w: 286, h: 440 },
      scale,
      names,
    );
    expect(xAt(narrow, MATRIX_NAME_X) - MATRIX_NAME_GAP - names).toBeCloseTo(
      MATRIX_EDGE,
      9,
    );
    // A wider one centres the block: the room left of the widest name equals
    // the room right of the last column.
    for (const w of [526, 1029]) {
      const wide = matrixTableView({ x: 0, y: 20, w, h: 560 }, scale, names);
      const left = xAt(wide, MATRIX_NAME_X) - MATRIX_NAME_GAP - names;
      expect(left).toBeCloseTo(w - xAt(wide, MATRIX_RIGHT_X), 9);
      // The rows are centred on the field's height.
      expect(projectInView([0, 0, 0], 0, 0, wide).y).toBeCloseTo(
        20 + 560 / 2,
        9,
      );
    }
  });
  it("fits a wide stage's matrix to its field, never smaller than the canvas-wide view", () => {
    const field = { w: 1029, h: 578 };
    const least = canvasView(1169, 680).scale;
    const scale = matrixFitScale(field, 146, least);
    expect(scale).toBeGreaterThan(least);
    expect(MATRIX_ROWS_SPAN * scale).toBeLessThanOrEqual(field.h + 1e-9);
    expect(matrixTableWidth(scale, 146)).toBeLessThanOrEqual(field.w + 1e-9);
    // One of the two bounds is met exactly: the matrix is as large as it can be.
    expect(
      Math.min(
        field.h - MATRIX_ROWS_SPAN * scale,
        field.w - matrixTableWidth(scale, 146),
      ),
    ).toBeCloseTo(0, 9);
    // A field smaller than the canvas-wide view keeps that view's scale.
    expect(matrixFitScale({ w: 400, h: 300 }, 146, least)).toBe(least);
  });
  it("stops the matrix's zoom-out where its rows keep their names apart", () => {
    // A phone's row pitch at 100% (19.3px): 90% is the least that keeps 16.5px.
    const phonePitch = (1.66 / 14) * 0.37 * 440;
    expect(matrixZoomFloor(phonePitch)).toBe(0.9);
    // A 1440 stage's (26.3px) keeps every step down to 70%.
    expect(matrixZoomFloor((1.66 / 14) * 222)).toBe(0.7);
    for (const pitch of [17, 18.9, phonePitch, 21, 24.3, 26.3, 40]) {
      const floor = matrixZoomFloor(pitch);
      expect(pitch * floor).toBeGreaterThanOrEqual(MATRIX_NAME_PITCH - 1e-9);
      // The floor is the least tenth that does.
      if (floor > 0.7)
        expect(pitch * (floor - 0.1)).toBeLessThan(MATRIX_NAME_PITCH);
    }
    // A pitch too small even at 100% keeps 100% (the zoom never goes above
    // its reset), and a missing pitch leaves the toolbar's own limit.
    expect(matrixZoomFloor(12)).toBe(1);
    expect(matrixZoomFloor(0)).toBe(0.7);
  });
});
