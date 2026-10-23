import type { PlanStep } from "../../lib/taskPlan";

export interface MissionNodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface MissionEdge {
  from: string;
  to: string;
  /** The line, ending at the arrow's tip. */
  path: string;
  /** An 8px open arrowhead at the tip, drawn as its own path. */
  head: string;
  /** Straight-line length of the drawn path, in px. */
  length: number;
}
export interface MissionGraphLayout {
  width: number;
  height: number;
  /** Ladder: two columns, top to bottom. Folded: four columns, two rows. */
  mode: "folded" | "ladder";
  /** Kept for callers that still ask whether the ladder is showing. */
  mobile: boolean;
  nodes: MissionNodeBox[];
  edges: MissionEdge[];
}

/*
 * Two layouts of one unchanged plan. Wide maps fold the plan into four
 * columns and two rows that both read left to right, like a wrapped line of
 * text: the fork (evidence and design, then data and build) runs in the first
 * row between the question and the join, and the last two steps start the
 * second row at the left. The one edge between the rows turns through the
 * gutter under the first row and enters its target's left edge. Gutters
 * between columns are at least 48px, so every dependency is a legible mark,
 * not a hairline pressed between two boxes.
 *
 * Narrower maps use the ladder: two columns, top to bottom, every edge a
 * straight line through a gap of at least 28px, the one horizontal edge
 * (verify to handoff) included.
 *
 * A node holds four lines: its number and title, its state, the routed
 * model, and that model's rank in the one evaluation that decided it.
 */
export const FOLD = {
  pad: 24,
  /* 52px between columns leaves at least 48px of drawn line once the
     arrow's tip stops short of the target's border. */
  gutter: 52,
  maxGutter: 96,
  maxNode: 188,
  minNode: 160,
  top: 8,
  /* The two lanes of the fork sit 16px apart and the rows 40px apart: in
     Plex Mono a plate holds two state lines (a running step's words wrap),
     so the plan keeps its whole first screen at 1440 x 1000 by spending
     less on the gaps. The edge between the rows still turns through 40px. */
  laneGap: 16,
  rowGap: 40,
  nodeHeight: 94,
} as const;
/** The map folds once four readable columns and 48px gutters fit. */
export const FOLD_MIN_WIDTH = 2 * FOLD.pad + 4 * FOLD.minNode + 3 * FOLD.gutter;
export const LADDER = {
  pad: 12,
  top: 12,
  rowGap: 32,
  /** The narrowest gap between the two columns, which the one horizontal
      edge crosses: at least 28px, like every vertical edge. */
  minColumnGap: 28,
  fullHeight: 94,
  halfHeight: 96,
  /** Half-width nodes narrower than this wrap their title and model name. */
  narrow: 150,
  narrowHeight: 124,
} as const;
const HEAD = 8; // arrowhead length
const TIP_GAP = 2; // the tip stops just short of the node's border
const RADIUS = 8; // corner radius of orthogonal turns

// Folded slots: [column, row] where row 0 is the upper branch, 1 the lower
// branch, 0.5 centred in the first row's band, 2 the second row.
const foldedSlots: Record<string, [number, number]> = {
  brief: [0, 0.5],
  evidence: [1, 0],
  design: [1, 1],
  data: [2, 0],
  build: [2, 1],
  integrate: [3, 0.5],
  verify: [0, 2],
  handoff: [1, 2],
};
// Ladder slots: [row, column] where column "full" spans both.
const ladderSlots: Record<string, [number, 0 | 1 | "full"]> = {
  brief: [0, "full"],
  evidence: [1, 0],
  design: [1, 1],
  data: [2, 0],
  build: [2, 1],
  integrate: [3, "full"],
  verify: [4, 0],
  handoff: [4, 1],
};

const round = (n: number) => Math.round(n * 100) / 100;

/** A right-pointing or downward open chevron whose tip is (x, y). */
function chevron(x: number, y: number, direction: "right" | "down") {
  const w = 4.5;
  return direction === "right"
    ? `M${round(x - HEAD)} ${round(y - w)}L${round(x)} ${round(y)}L${round(x - HEAD)} ${round(y + w)}`
    : `M${round(x - w)} ${round(y - HEAD)}L${round(x)} ${round(y)}L${round(x + w)} ${round(y - HEAD)}`;
}

/** Orthogonal path through `points`, each corner rounded by RADIUS. */
function orthogonal(points: [number, number][]) {
  let d = `M${round(points[0][0])} ${round(points[0][1])}`;
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [px, py] = points[i - 1];
    const [x, y] = points[i];
    length += Math.abs(x - px) + Math.abs(y - py);
    const next = points[i + 1];
    if (!next) {
      d += `L${round(x)} ${round(y)}`;
      continue;
    }
    // Shorten this segment and the next by the radius, joined by a curve.
    const inLen = Math.abs(x - px) + Math.abs(y - py);
    const outLen = Math.abs(next[0] - x) + Math.abs(next[1] - y);
    const r = Math.min(RADIUS, inLen / 2, outLen / 2);
    const ux = Math.sign(x - px),
      uy = Math.sign(y - py);
    const vx = Math.sign(next[0] - x),
      vy = Math.sign(next[1] - y);
    d += `L${round(x - ux * r)} ${round(y - uy * r)}`;
    d += `Q${round(x)} ${round(y)} ${round(x + vx * r)} ${round(y + vy * r)}`;
  }
  return { d, length };
}

/**
 * Responsive presentation only: ids and edges come from the unchanged
 * dependency plan. `measured` raises a node's height when its content needs
 * more room than the default (a long model name wraps rather than being
 * cut), and the rows below move down with it.
 */
export function buildMissionLayout(
  steps: PlanStep[],
  requestedWidth: number,
  measured: Record<string, number> = {},
): MissionGraphLayout {
  const width = Number.isFinite(requestedWidth)
    ? Math.max(260, requestedWidth)
    : 800;
  for (const step of steps)
    if (!foldedSlots[step.id])
      throw new Error(`No mission layout for step ${step.id}`);
  const folded = width >= FOLD_MIN_WIDTH;
  const need = (id: string, base: number) => Math.max(base, measured[id] ?? 0);
  const nodes: MissionNodeBox[] = [];
  let height: number;

  if (folded) {
    const node = Math.min(
      FOLD.maxNode,
      (width - 2 * FOLD.pad - 3 * FOLD.gutter) / 4,
    );
    const gutter = Math.min(
      FOLD.maxGutter,
      (width - 2 * FOLD.pad - 4 * node) / 3,
    );
    const x0 = (width - (4 * node + 3 * gutter)) / 2;
    const col = (c: number) => x0 + c * (node + gutter);
    // Each lane is as tall as its tallest node.
    const laneHeight = (row: number) =>
      Math.max(
        FOLD.nodeHeight,
        ...steps
          .filter((s) => foldedSlots[s.id][1] === row)
          .map((s) => need(s.id, FOLD.nodeHeight)),
      );
    const upper = laneHeight(0),
      lower = laneHeight(1);
    const centred = Math.max(
      FOLD.nodeHeight,
      ...steps
        .filter((s) => foldedSlots[s.id][1] === 0.5)
        .map((s) => need(s.id, FOLD.nodeHeight)),
    );
    const band = Math.max(upper + FOLD.laneGap + lower, centred);
    const second = FOLD.top + band + FOLD.rowGap;
    const last = laneHeight(2);
    for (const step of steps) {
      const [c, row] = foldedSlots[step.id];
      const h = need(step.id, FOLD.nodeHeight);
      const y =
        row === 0
          ? FOLD.top
          : row === 1
            ? FOLD.top + band - lower
            : row === 0.5
              ? FOLD.top + (band - h) / 2
              : second;
      nodes.push({ id: step.id, x: col(c), y, width: node, height: h });
    }
    height = second + last + FOLD.top;
  } else {
    const inner = width - 2 * LADDER.pad;
    // The gap between the two columns carries the one horizontal edge.
    const columnGap = Math.min(48, Math.max(LADDER.minColumnGap, inner * 0.06));
    const half = (inner - columnGap) / 2;
    const halfBase =
      half < LADDER.narrow ? LADDER.narrowHeight : LADDER.halfHeight;
    let y = LADDER.top;
    for (let row = 0; row <= 4; row++) {
      const inRow = steps.filter((s) => ladderSlots[s.id][0] === row);
      const rowHeight = Math.max(
        ...inRow.map((s) =>
          need(
            s.id,
            ladderSlots[s.id][1] === "full" ? LADDER.fullHeight : halfBase,
          ),
        ),
      );
      for (const step of inRow) {
        const column = ladderSlots[step.id][1];
        nodes.push({
          id: step.id,
          x:
            column === "full"
              ? LADDER.pad
              : LADDER.pad + column * (half + columnGap),
          y,
          width: column === "full" ? inner : half,
          height: rowHeight,
        });
      }
      y += rowHeight + LADDER.rowGap;
    }
    height = y - LADDER.rowGap + LADDER.top;
    // Keep the plan's own order for callers that index by step.
    nodes.sort(
      (a, b) =>
        steps.findIndex((s) => s.id === a.id) -
        steps.findIndex((s) => s.id === b.id),
    );
  }

  const box = (id: string) => nodes.find((n) => n.id === id)!;
  const edges = steps.flatMap((target) =>
    target.dependsOn.map((from): MissionEdge => {
      if (!nodes.some((n) => n.id === from))
        throw new Error(`Unknown dependency ${from}`);
      const a = box(from),
        b = box(target.id);
      let points: [number, number][];
      let direction: "right" | "down";
      if (
        folded &&
        foldedSlots[target.id][1] === 2 &&
        foldedSlots[from][1] !== 2
      ) {
        // The wrap: down into the gutter under the first row, back to the
        // left edge of the plan, down beside the target, then into its
        // left edge.
        const x1 = a.x + a.width / 2;
        const y1 = a.y + a.height;
        const gutterY = b.y - FOLD.rowGap / 2;
        const laneX = b.x - FOLD.pad / 2;
        const y2 = b.y + b.height / 2;
        points = [
          [x1, y1],
          [x1, gutterY],
          [laneX, gutterY],
          [laneX, y2],
          [b.x - TIP_GAP, y2],
        ];
        direction = "right";
      } else if (folded || a.y === b.y) {
        // Left to right: out of the source's right edge, through the
        // gutter's middle, into the target's left edge.
        const x1 = a.x + a.width;
        const y1 = a.y + a.height / 2;
        const x2 = b.x - TIP_GAP;
        const y2 = b.y + b.height / 2;
        const mid = (x1 + x2) / 2;
        points =
          Math.abs(y1 - y2) < 0.5
            ? [
                [x1, y1],
                [x2, y2],
              ]
            : [
                [x1, y1],
                [mid, y1],
                [mid, y2],
                [x2, y2],
              ];
        direction = "right";
      } else {
        // Ladder: straight down, at the narrower box's centre.
        const x = a.width <= b.width ? a.x + a.width / 2 : b.x + b.width / 2;
        points = [
          [x, a.y + a.height],
          [x, b.y - TIP_GAP],
        ];
        direction = "down";
      }
      const { d, length } = orthogonal(points);
      const [tx, ty] = points[points.length - 1];
      return {
        from,
        to: target.id,
        path: d,
        head: chevron(tx, ty, direction),
        length: round(length),
      };
    }),
  );
  return {
    width,
    height: round(height),
    mode: folded ? "folded" : "ladder",
    mobile: !folded,
    nodes,
    edges,
  };
}

export function shortStepTitle(step: PlanStep) {
  const titles: Record<string, string> = {
    brief: "Define question",
    evidence: "Map evidence",
    data: step.title.includes("Extract")
      ? "Extract observations"
      : "Build data",
    integrate: "Connect evidence",
    verify: "Verify result",
    handoff: "Package handoff",
  };
  return (
    titles[step.id] ||
    step.title
      .replace("Specify visual encodings", "Design encodings")
      .replace("Design the analysis", "Design analysis")
      .replace("Design the interfaces", "Design interfaces")
      .replace("Build the visual scene", "Build visual scene")
      .replace("Implement the workspace", "Build workspace")
      .replace("Run the analysis", "Run analysis")
  );
}
