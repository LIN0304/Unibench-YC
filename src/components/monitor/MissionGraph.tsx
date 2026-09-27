import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Circle, CircleAlert, X } from "lucide-react";
import type { Candidate, StepRun, TaskPlan } from "../../lib/taskPlan";
import { CompanyMark } from "../CompanyMark";
import { buildMissionLayout, shortStepTitle } from "./missionLayout";

export function MissionGraph({
  plan,
  run,
  selected,
  assignments,
  onSelect,
}: {
  plan: TaskPlan;
  run: StepRun[];
  selected: string;
  assignments: Record<string, Candidate | undefined>;
  onSelect: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const markerId = `mission-arrow-${useId().replace(/:/g, "")}`;
  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(
    () => buildMissionLayout(plan.steps, width),
    [plan.steps, width],
  );
  // The selected step's declared dependencies (upstream) and the steps
  // that depend on it (downstream). Selecting a step highlights exactly
  // these edges and dims the rest: a selection, not traffic
  // (Taste recipe MOTION-DIAGRAM-01).
  const lineage = useMemo(() => {
    const direction = (edge: { from: string; to: string }) =>
      edge.to === selected
        ? "upstream"
        : edge.from === selected
          ? "downstream"
          : null;
    const nodes = new Map<string, "upstream" | "downstream">();
    for (const edge of layout.edges) {
      const side = direction(edge);
      if (side) nodes.set(side === "upstream" ? edge.from : edge.to, side);
    }
    return { direction, nodes };
  }, [layout.edges, selected]);
  // While the plan first draws itself, the first highlight waits for it;
  // once the reader selects another step, highlights follow at once.
  const [firstSelection] = useState(selected);
  const selectionMoved = useRef(false);
  if (selected !== firstSelection) selectionMoved.current = true;
  return (
    <div
      ref={host}
      className="mission-graph-host"
      data-layout={layout.mobile ? "ladder" : "folded"}
    >
      <div
        className="mission-dag"
        style={{ height: layout.height }}
        role="group"
        aria-label="Mission dependency map, eight connected steps"
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          aria-hidden="true"
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path
                d="M1 1L7 4L1 7"
                fill="none"
                stroke="context-stroke"
                strokeWidth="1.4"
              />
            </marker>
          </defs>
          {layout.edges.map((edge) => {
            const state = run.find((r) => r.id === edge.to)!;
            const side = lineage.direction(edge);
            return (
              <g
                key={`${edge.from}-${edge.to}`}
                className={`dag-edge ${state.status} ${side ? `is-${side}` : "is-dimmed"}`}
              >
                <path d={edge.path} markerEnd={`url(#${markerId})`} />
                {state.status === "running" && (
                  <path className="dag-packet" d={edge.path} />
                )}
              </g>
            );
          })}
          {/* The highlight redraws along each linked edge in its own
              direction, dependency first, whenever the selection changes
              (the key); it never repeats while the selection stays. */}
          <g
            className={`dag-lineage ${selectionMoved.current ? "" : "is-initial"}`}
            key={selected}
          >
            {layout.edges.map((edge) => {
              const side = lineage.direction(edge);
              if (!side) return null;
              const state = run.find((r) => r.id === edge.to)!;
              return (
                <path
                  key={`${edge.from}-${edge.to}`}
                  className={`dag-lineage-edge ${state.status} is-${side}`}
                  d={edge.path}
                  pathLength={1}
                />
              );
            })}
          </g>
          {!layout.mobile && (
            <text className="dag-completion-label" x="18" y="375">
              VERIFY → HANDOFF
            </text>
          )}
        </svg>
        {plan.steps.map((step, index) => {
          const box = layout.nodes.find((n) => n.id === step.id)!;
          const state = run.find((s) => s.id === step.id)!;
          const route = assignments[step.id];
          const Icon =
            state.status === "succeeded"
              ? Check
              : state.status === "failed"
                ? X
                : state.status === "blocked"
                  ? CircleAlert
                  : Circle;
          return (
            <button
              key={step.id}
              className={`dag-node ${state.status} ${selected === step.id ? "selected" : lineage.nodes.has(step.id) ? `is-${lineage.nodes.get(step.id)}` : "is-dimmed"}`}
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
              }}
              aria-label={`Step ${index + 1}: ${step.title}, ${state.status}`}
              aria-pressed={selected === step.id}
              onClick={() => onSelect(step.id)}
            >
              <span className="dag-node-index">
                <span>{String(index + 1).padStart(2, "0")}</span>
                <span>
                  <Icon size={12} />
                  {state.status}
                </span>
              </span>
              <strong>{shortStepTitle(step)}</strong>
              <span
                className="dag-node-model"
                title={route?.model.name || "No eligible route"}
              >
                {route && (
                  <CompanyMark provider={route.model.provider} size={16} />
                )}
                <span>{route?.model.name || "No eligible route"}</span>
              </span>
              <span
                className="dag-node-progress"
                style={{
                  transform: `scaleX(${state.status === "succeeded" ? 1 : state.ticks / 3})`,
                }}
              />
            </button>
          );
        })}
      </div>
      <div className="graph-legend">
        <span>
          <i className="legend-running" />
          Running
        </span>
        <span>
          <i className="legend-done" />
          Complete
        </span>
        <span>
          <i className="legend-blocked" />
          Blocked
        </span>
        <span>
          <i className="legend-lineage" />
          Linked to selection
        </span>
        <span>Arrow = dependency</span>
      </div>
    </div>
  );
}
