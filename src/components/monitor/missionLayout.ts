import type { PlanStep } from "../../lib/taskPlan";

export interface MissionNodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface MissionGraphLayout {
  width: number;
  height: number;
  mobile: boolean;
  nodes: MissionNodeBox[];
  edges: { from: string; to: string; path: string }[];
}

const desktopSlots: Record<string, [number, number]> = {
  brief: [0, 124],
  evidence: [1, 16],
  design: [1, 220],
  data: [2, 16],
  build: [2, 220],
  integrate: [3, 124],
  verify: [3, 332],
  handoff: [2, 332],
};
const mobileSlots: Record<string, [number, number, boolean]> = {
  brief: [0, 8, true],
  evidence: [0, 94, false],
  design: [1, 94, false],
  data: [0, 196, false],
  build: [1, 196, false],
  integrate: [0, 298, true],
  verify: [0, 384, false],
  handoff: [1, 384, false],
};

/** Responsive presentation only: IDs and edges come from the unchanged dependency plan. */
export function buildMissionLayout(
  steps: PlanStep[],
  requestedWidth: number,
): MissionGraphLayout {
  const width = Number.isFinite(requestedWidth)
    ? Math.max(260, requestedWidth)
    : 800;
  const mobile = width < 620;
  const columnWidth = mobile ? (width - 48) / 2 : (width - 104) / 4;
  const nodes = steps.map((step): MissionNodeBox => {
    if (!desktopSlots[step.id])
      throw new Error(`No mission layout for step ${step.id}`);
    if (mobile) {
      const [column, y, full] = mobileSlots[step.id];
      return {
        id: step.id,
        x: 16 + column * (columnWidth + 16),
        y,
        width: full ? width - 32 : columnWidth,
        height: full ? 66 : 82,
      };
    }
    const [column, y] = desktopSlots[step.id];
    return {
      id: step.id,
      x: 16 + column * (columnWidth + 24),
      y,
      width: columnWidth,
      height: 94,
    };
  });
  const edges = steps.flatMap((target) =>
    target.dependsOn.map((from) => {
      const a = nodes.find((n) => n.id === from);
      const b = nodes.find((n) => n.id === target.id)!;
      if (!a) throw new Error(`Unknown dependency ${from}`);
      let path: string;
      if ((mobile && from !== "verify") || (!mobile && from === "integrate")) {
        const x1 = a.x + a.width / 2,
          y1 = a.y + a.height;
        const x2 = b.x + b.width / 2,
          y2 = b.y;
        const mid = (y1 + y2) / 2;
        path = `M${x1} ${y1} C${x1} ${mid},${x2} ${mid},${x2} ${y2}`;
      } else {
        const reverse = !mobile && from === "verify";
        const x1 = reverse ? a.x : a.x + a.width;
        const x2 = reverse ? b.x + b.width : b.x;
        const y1 = a.y + a.height / 2,
          y2 = b.y + b.height / 2;
        const mid = (x1 + x2) / 2;
        path = `M${x1} ${y1} C${mid} ${y1},${mid} ${y2},${x2} ${y2}`;
      }
      return { from, to: target.id, path };
    }),
  );
  return { width, height: mobile ? 482 : 444, mobile, nodes, edges };
}

export function shortStepTitle(step: PlanStep) {
  const titles: Record<string, string> = {
    brief: "Define the question",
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
