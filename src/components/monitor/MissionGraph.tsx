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
            return (
              <g
                key={`${edge.from}-${edge.to}`}
                className={`dag-edge ${state.status}`}
              >
                <path d={edge.path} markerEnd={`url(#${markerId})`} />
                {state.status === "running" && (
                  <path className="dag-packet" d={edge.path} />
                )}
              </g>
            );
          })}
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
          const number = String(index + 1).padStart(2, "0");
          const routeName = route?.model.name || "No eligible route";
          return (
            <button
              key={step.id}
              className={`dag-node ${state.status} ${selected === step.id ? "selected" : ""}`}
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
              }}
              // The name reads the node in the order it is drawn.
              aria-label={`Step ${number}, ${state.status}: ${shortStepTitle(step)}, ${routeName}`}
              aria-pressed={selected === step.id}
              title={step.title}
              onClick={() => onSelect(step.id)}
            >
              <span className="dag-node-index">
                <span>{number}</span>{" "}
                <span>
                  <Icon size={12} />
                  {state.status}
                </span>
              </span>{" "}
              <strong>{shortStepTitle(step)}</strong>{" "}
              <span className="dag-node-model" title={routeName}>
                {route && (
                  <CompanyMark
                    provider={route.model.provider}
                    size={16}
                    decorative
                  />
                )}
                <span>{routeName}</span>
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
        <span>Arrow = dependency</span>
      </div>
    </div>
  );
}
