import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Check, Circle, CircleAlert, Pause, X } from "lucide-react";
import { motionMs } from "../../lib/motion";
import { STEP_TICKS } from "../../lib/taskPlan";
import type { StepRoute, StepRun, TaskPlan } from "../../lib/taskPlan";
import { CompanyMark } from "../CompanyMark";
import { buildMissionLayout, shortStepTitle } from "./missionLayout";

/** "Queued", "Running · tick 2 of 3", "Paused · tick 1 of 3", … */
export function stepStateWords(state: StepRun, advancing: boolean) {
  if (state.status === "running")
    return `${advancing ? "Running" : "Paused"} · tick ${state.ticks} of ${STEP_TICKS}`;
  return {
    queued: "Queued",
    succeeded: "Complete",
    failed: "Failed",
    blocked: "Blocked",
  }[state.status];
}

/*
 * A model's name wraps between words, but a short last token stays with
 * the word before it ("Claude Fable 5" never leaves "5" alone on a line).
 */
const keepTail = (name: string) => name.replace(/ (\S{1,3})$/, "\u00a0$1");
/**
 * A verbatim evaluation name, its text unchanged, whose hyphenated words
 * are each one box: "Terminal-Bench 4.0" wraps before "4.0", never after
 * "Terminal-". A word wider than the whole line still wraps inside itself.
 */
const keepHyphenated = (name: string) =>
  name.split(/(\s+)/).map((part, i) =>
    part.includes("-") ? (
      <span key={i} className="dag-node-word">
        {part}
      </span>
    ) : (
      part
    ),
  );

/** The route in words: "GPT-6 Astra (1 of 4, Agents' Last Exam)". */
export function routeWords(route: StepRoute | undefined) {
  if (!route || route.state === "no-evidence") return "No eligible route";
  if (route.state === "choose")
    return "No declared evaluation in this report, choose one";
  if (!route.routed || !route.deciding) return "No eligible route";
  const rank = route.routed.rank!;
  return `${route.routed.model.name} (${rank.tied ? "tied " : ""}${rank.label.replace(/^=/, "")}, ${route.deciding.benchmark.name}${route.tieBrokenByName ? ", tie broken by name" : ""})`;
}

/*
 * The plate width under which a running step's state words ("Running · tick
 * 2 of 3", 21 glyphs of 12px Plex Mono after a 12px glyph) take two lines.
 * Below it every plate keeps room for two state lines, so a step that
 * starts running never grows its plate and moves the rows below.
 */
const STATE_ROOM = 194;

/*
 * The state lamp on a node: one cell per simulated tick of the step (three),
 * lit as the ticks run, all three once it completes. It is a shape beside
 * the state's words and glyph, never a colour on its own, and never ember
 * (D-10): lit cells are white-hot. While the simulation advances, the cell
 * of the tick just taken is re-keyed, so it plays one finite ignition per
 * 900ms tick; paused, failed, hidden or reset it holds still, so at rest
 * nothing in the map animates (D-4: the lamp moves only while a simulation
 * the reader started is playing).
 */
function StepLamp({
  state,
  advancing,
}: {
  state: StepRun;
  advancing: boolean;
}) {
  const lit =
    state.status === "succeeded"
      ? STEP_TICKS
      : state.status === "running"
        ? state.ticks
        : 0;
  const stepping = advancing && state.status === "running" && lit > 0;
  return (
    <span className="dag-node-lamp" aria-hidden="true" data-lit={lit}>
      {Array.from({ length: STEP_TICKS }, (_, i) => (
        <i
          key={stepping && i === lit - 1 ? `tick-${state.ticks}` : i}
          data-on={i < lit || undefined}
          data-step={(stepping && i === lit - 1) || undefined}
          data-head={(state.status === "running" && i === lit - 1) || undefined}
        />
      ))}
    </span>
  );
}

export function MissionGraph({
  plan,
  run,
  selected,
  routes,
  advancing,
  onSelect,
}: {
  plan: TaskPlan;
  run: StepRun[];
  selected: string;
  routes: Record<string, StepRoute>;
  advancing: boolean;
  onSelect: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const dag = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // Node heights a long model name needs, measured at this width only.
  const [measured, setMeasured] = useState<{
    width: number;
    heights: Record<string, number>;
  }>({ width: 0, heights: {} });
  // The selection when the view was last hidden (or first drawn): its
  // lineage is shown at rest. Showing a hidden view restarts its CSS
  // animations, so a lineage the reader already watched draw would draw
  // again on every return; resting it whenever the view is hidden keeps a
  // revisit as the reader left it. Null once the selection moves.
  const [rest, setRest] = useState<string | null>(selected);
  const selectedNow = useRef(selected);
  selectedNow.current = selected;
  if (rest !== null && rest !== selected) setRest(null);
  useLayoutEffect(() => {
    if (!host.current) return;
    const first = host.current.getBoundingClientRect().width;
    if (first > 0) setWidth(Math.round(first));
    // A hidden view measures 0: keep the last real width, and rest the
    // lineage. App mounts the monitor hidden a moment before it shows it,
    // so the first real width comes with the frame that shows the view:
    // it is applied before that frame is painted, so the map never shows
    // one frame laid out for a guessed width and then refolds.
    const observer = new ResizeObserver(([entry]) => {
      const value = entry.contentRect.width;
      if (value > 0) flushSync(() => setWidth(Math.round(value)));
      else setRest(selectedNow.current);
    });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const heights = measured.width === width ? measured.heights : {};
  // Until the map has been measured (it mounts hidden), lay it out for the
  // width the window suggests; the first visible frame uses the real one.
  const layout = useMemo(
    () =>
      buildMissionLayout(
        plan.steps,
        width || Math.max(260, window.innerWidth - 64),
        heights,
      ),
    [plan.steps, width, heights],
  );
  const layoutNow = useRef(layout);
  layoutNow.current = layout;
  const widthNow = useRef(width);
  widthNow.current = width;
  // Grow a node whose content needs more room (a long model name wraps
  // rather than being cut); the rows below move down with it.
  useLayoutEffect(() => {
    // The view App shows commits with this component re-rendered: take the
    // real width then, inside that commit, so even the frame's own script
    // (before any resize observer runs) sees the map laid out for it.
    const real = Math.round(host.current?.getBoundingClientRect().width ?? 0);
    if (real > 0 && real !== width) {
      setWidth(real);
      return;
    }
    const root = dag.current;
    if (!root || !width) return;
    measure();
  });
  // A node's content can also grow without a render (web fonts arriving):
  // measure again whenever a node's own size changes.
  const measure = () => {
    const root = dag.current;
    const at = widthNow.current;
    if (!root || !at) return;
    const grow: Record<string, number> = {};
    for (const box of layoutNow.current.nodes) {
      const el = root.querySelector<HTMLElement>(
        `.dag-node[data-step="${box.id}"]`,
      );
      // Its height in the layout: a node under a finger is drawn a little
      // smaller or larger (src/cosmic/press.ts), and that is no reason to grow.
      const need = el
        ? Math.ceil(parseFloat(getComputedStyle(el).height) - 0.01) || 0
        : 0;
      if (need > box.height + 0.5) grow[box.id] = need;
    }
    if (Object.keys(grow).length)
      setMeasured((prev) => ({
        width: at,
        heights: { ...(prev.width === at ? prev.heights : {}), ...grow },
      }));
  };
  const measureNow = useRef(measure);
  measureNow.current = measure;
  useLayoutEffect(() => {
    const root = dag.current;
    if (!root) return;
    const observer = new ResizeObserver(() => measureNow.current());
    for (const el of root.querySelectorAll(".dag-node")) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /* Arrival, once per plan: the edges draw and the nodes fade in only while
     data-arrival is "pending". The attribute turns "done" on a timer (at
     once under reduced motion) and stays done while the view is hidden and
     shown again, when the run resets, and when any step changes state, so
     nothing ever redraws. A new plan (goal, skill or version) arrives once. */
  const planKey = `${plan.version}|${plan.skill}|${plan.goal}`;
  const [arrival, setArrival] = useState<{ key: string; done: boolean }>({
    key: planKey,
    done: false,
  });
  const pending = arrival.key !== planKey || !arrival.done;
  if (arrival.key !== planKey) setArrival({ key: planKey, done: false });
  useEffect(() => {
    if (!pending) return;
    const root = dag.current;
    if (!root) return;
    let timer = 0;
    let fallback = 0;
    let observer: MutationObserver | null = null;
    const finish = () => setArrival({ key: planKey, done: true });
    // The arrival plays with its block's own arrival (the choreography's
    // rise on .mission-flight): the CSS keys on .reveal-in, so a block that
    // waits below the fold draws when it scrolls in. The timer that ends
    // the arrival starts then too, after the block's delay.
    const block = root.closest<HTMLElement>(".mission-flight");
    const settle = motionMs("--motion-settle", 1000);
    // The timer counts from the second frame after the reveal, when the
    // arrival's animations have begun: on a busy machine whose frames come
    // slowly, a timer counted from the class change alone could end the
    // arrival before its first frame was painted. A hidden tab paints no
    // frames, so there it counts at once.
    let frame = 0;
    const start = () => {
      const delay =
        parseFloat(block?.style.getPropertyValue("--reveal-delay") ?? "") || 0;
      const count = () => (timer = window.setTimeout(finish, settle + delay));
      if (document.hidden) count();
      else
        frame = requestAnimationFrame(
          () => (frame = requestAnimationFrame(count)),
        );
    };
    if (!settle || !block) finish();
    else if (block.classList.contains("reveal-in")) start();
    else {
      observer = new MutationObserver(() => {
        if (!block.classList.contains("reveal-in")) return;
        observer?.disconnect();
        window.clearTimeout(fallback);
        start();
      });
      observer.observe(block, { attributes: true, attributeFilter: ["class"] });
      // No reveal on its way (the block is not choreographed here): the
      // plan is simply drawn. A block waiting below the fold keeps waiting,
      // and so does a view App has mounted but not shown yet (on a busy
      // machine its first showing can take longer than this).
      const arm = () => {
        fallback = window.setTimeout(() => {
          if (block.classList.contains("reveal-pending")) return;
          if (block.closest("[hidden]")) {
            arm();
            return;
          }
          observer?.disconnect();
          finish();
        }, 1500);
      };
      arm();
    }
    // The last arrowhead ending may finish the arrival sooner.
    const heads = layout.edges.length;
    let ended = 0;
    const onEnd = (event: AnimationEvent) => {
      if (event.animationName === "mn-arrive-head" && ++ended >= heads)
        finish();
    };
    root.addEventListener("animationend", onEnd);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
      observer?.disconnect();
      root.removeEventListener("animationend", onEnd);
    };
    // Keyed on the plan: a state change never restarts the arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, planKey]);

  // The selected step's declared dependencies (upstream) and the steps
  // that depend on it (downstream). Selecting a step draws exactly these
  // edges in the lineage ink: a selection, not traffic.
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
  // A step that completes acknowledges it once: its check settles in while
  // the step is fresh, for as long as that takes, and then rests. It never
  // replays when the view is shown again or the map re-renders.
  const [fresh, setFresh] = useState<string[]>([]);
  const statuses = useRef(new Map(run.map((s) => [s.id, s.status])));
  const freshTimers = useRef(new Set<number>());
  useEffect(
    () => () => {
      for (const timer of freshTimers.current) window.clearTimeout(timer);
    },
    [],
  );
  useLayoutEffect(() => {
    const done = run
      .filter(
        (s) =>
          s.status === "succeeded" &&
          statuses.current.get(s.id) !== "succeeded",
      )
      .map((s) => s.id);
    statuses.current = new Map(run.map((s) => [s.id, s.status]));
    // The acknowledgement's own length; 0 under reduced motion, when the
    // check is simply there.
    const settle = motionMs("--motion-continuity", 340);
    if (!done.length || !settle || pending) return;
    setFresh((ids) => [...new Set([...ids, ...done])]);
    // Each completion rests on its own timer, whatever the run does next;
    // the margin lets a frame that starts late still finish the check.
    const timer = window.setTimeout(() => {
      freshTimers.current.delete(timer);
      setFresh((ids) => ids.filter((id) => !done.includes(id)));
    }, settle + 300);
    freshTimers.current.add(timer);
  }, [run, pending]);

  const stateOf = (id: string) => run.find((r) => r.id === id)!;
  const titleOf = (id: string) =>
    plan.steps.find((s) => s.id === id)?.title ?? id;
  const dependents = (id: string) =>
    plan.steps.filter((s) => s.dependsOn.includes(id));
  const nodeName = (index: number) => {
    const step = plan.steps[index];
    const state = stateOf(step.id);
    const status =
      state.status === "running"
        ? `${advancing ? "running" : "paused"} at tick ${state.ticks} of ${STEP_TICKS}`
        : state.status;
    const after = dependents(step.id);
    return [
      `Step ${index + 1}: ${step.title}, ${status}.`,
      `Route: ${routeWords(routes[step.id])}.`,
      `Depends on: ${step.dependsOn.length ? step.dependsOn.map(titleOf).join(", ") : "nothing, entry point"}.`,
      `Unblocks: ${after.length ? after.map((s) => s.title).join(", ") : "nothing, final step"}.`,
    ].join(" ");
  };

  return (
    <div ref={host} className="mission-graph-host" data-layout={layout.mode}>
      <div
        ref={dag}
        className="mission-dag"
        data-arrival={pending ? "pending" : "done"}
        style={{ height: layout.height }}
        role="group"
        aria-label="Mission dependency map, eight connected steps"
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          aria-hidden="true"
          focusable="false"
        >
          {/* Linked steps: a hairline ring 3px outside the node, in the
              mark ink, painted under the edges so an arrow is never cut. */}
          {layout.nodes
            .filter((box) => lineage.nodes.has(box.id))
            .map((box) => (
              <rect
                key={`ring-${box.id}`}
                className={`dag-ring is-${lineage.nodes.get(box.id)}`}
                x={box.x - 3.5}
                y={box.y - 3.5}
                width={box.width + 7}
                height={box.height + 7}
                rx={0}
              />
            ))}
          {layout.edges.map((edge) => {
            const state = stateOf(edge.to);
            const side = lineage.direction(edge);
            return (
              <g
                key={`${edge.from}-${edge.to}`}
                className={`dag-edge ${state.status} ${side ? `is-${side}` : "is-dimmed"}`}
                data-edge={`${edge.from}-${edge.to}`}
              >
                {/* pathLength only while arriving: it would rescale the
                    blocked dash once the plan is at rest. */}
                <path
                  className="dag-edge-line"
                  d={edge.path}
                  pathLength={pending ? 1 : undefined}
                />
                <path className="dag-edge-head" d={edge.head} />
              </g>
            );
          })}
          {/* The highlight draws along each linked edge in its own
              direction, dependency first, whenever the selection changes
              (the key); it never repeats while the selection stays. */}
          <g
            className={`dag-lineage ${rest === selected ? "is-initial" : ""}`}
            key={selected}
          >
            {layout.edges.map((edge) => {
              const side = lineage.direction(edge);
              if (!side) return null;
              const state = stateOf(edge.to);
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
        </svg>
        {plan.steps.map((step, index) => {
          const box = layout.nodes.find((n) => n.id === step.id)!;
          const state = stateOf(step.id);
          const route = routes[step.id];
          const routed = route?.routed;
          const paused = state.status === "running" && !advancing;
          const Icon =
            state.status === "succeeded"
              ? Check
              : state.status === "failed"
                ? X
                : state.status === "blocked"
                  ? CircleAlert
                  : paused
                    ? Pause
                    : Circle;
          return (
            <button
              key={step.id}
              data-step={step.id}
              data-advancing={
                state.status === "running" ? String(advancing) : undefined
              }
              className={`dag-node cs-bracketed ${state.status} ${selected === step.id ? "selected" : lineage.nodes.has(step.id) ? `is-${lineage.nodes.get(step.id)}` : "is-dimmed"}${fresh.includes(step.id) ? " is-fresh" : ""}`}
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                minHeight: box.height,
              }}
              data-tight-state={box.width < STATE_ROOM || undefined}
              aria-label={nodeName(index)}
              aria-pressed={selected === step.id}
              onClick={() => onSelect(step.id)}
            >
              <span className="dag-node-head">
                <span className="dag-node-number">{index + 1}</span>
                <strong className="dag-node-title">
                  {shortStepTitle(step)}
                </strong>
              </span>
              <span className="dag-node-state">
                <span className="dag-node-state-line">
                  <Icon size={12} aria-hidden="true" />
                  {stepStateWords(state, advancing)}
                </span>
              </span>
              <StepLamp state={state} advancing={advancing} />
              <span className="dag-node-route">
                {routed ? (
                  <>
                    <CompanyMark provider={routed.model.provider} size={16} />
                    <span className="dag-node-model">
                      {keepTail(routed.model.name)}
                    </span>
                    {/* "1 of 4 in Agents' Last Exam": a rank on the map
                        always names the one evaluation it was read in. */}
                    {routed.rank && route.deciding && (
                      <span className="dag-node-rank">
                        {routed.rank.label} in{" "}
                        <span className="dag-node-eval" data-verbatim>
                          {keepHyphenated(route.deciding.benchmark.name)}
                        </span>
                      </span>
                    )}
                  </>
                ) : (
                  <span className="dag-node-model is-missing">
                    {route?.state === "choose"
                      ? "Choose an evaluation"
                      : "No eligible route"}
                  </span>
                )}
              </span>
              <span
                className="dag-node-progress"
                aria-hidden="true"
                style={{
                  transform: `scaleX(${state.status === "succeeded" ? 1 : state.ticks / STEP_TICKS})`,
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The map's key. AgentMonitor sets it in its own row of the instrument:
 * under the map and the docked step details together, so the dock stays as
 * tall as the map alone and is whole in a laptop's first screen; under the
 * map itself when the details sit inline or in a sheet.
 */
export function MissionKey() {
  return (
    <div className="graph-foot">
      <div className="graph-legend" aria-label="Map key">
        <span>
          <i className="legend-running" aria-hidden="true" />
          Running
        </span>
        <span>
          <i className="legend-done" aria-hidden="true" />
          Complete
        </span>
        <span>
          <i className="legend-failed" aria-hidden="true" />
          Failed
        </span>
        <span>
          <i className="legend-blocked" aria-hidden="true" />
          Blocked
        </span>
        <span>
          <i className="legend-lineage" aria-hidden="true" />
          Linked to the selected step
        </span>
        <span className="legend-arrow">
          <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
            <path d="M1 5H20" />
            <path d="M12.5 0.5L20 5L12.5 9.5" />
          </svg>
          Depends on the step it leaves
        </span>
      </div>
    </div>
  );
}

/**
 * The plan as a list: the map's text equivalent, always on the page (never
 * behind a disclosure), one item per step with its state, its route and
 * both directions of its dependencies in words. AgentMonitor sets it after
 * the run ledger, so the map, its dock and the ledger keep their places.
 */
export function PlanList({
  plan,
  run,
  routes,
  advancing,
}: {
  plan: TaskPlan;
  run: StepRun[];
  routes: Record<string, StepRoute>;
  advancing: boolean;
}) {
  const headingId = useId();
  const stateOf = (id: string) => run.find((r) => r.id === id)!;
  const titleOf = (id: string) =>
    plan.steps.find((s) => s.id === id)?.title ?? id;
  const dependents = (id: string) =>
    plan.steps.filter((s) => s.dependsOn.includes(id));
  return (
    <section className="plan-list" aria-labelledby={headingId}>
      <h2 id={headingId} className="monitor-heading">
        Plan as a list
      </h2>
      <ol>
        {plan.steps.map((step, index) => {
          const state = stateOf(step.id);
          const after = dependents(step.id);
          return (
            <li key={step.id}>
              <strong>{step.title}</strong>
              <span>
                {stepStateWords(state, advancing)}. Route:{" "}
                {routeWords(routes[step.id])}.
              </span>
              <span>
                Depends on:{" "}
                {step.dependsOn.length
                  ? step.dependsOn.map(titleOf).join(", ")
                  : "nothing (entry point)"}
                . Unblocks:{" "}
                {after.length
                  ? after.map((s) => s.title).join(", ")
                  : "nothing (final step)"}
                .
              </span>
              <span className="sr-only">Step {index + 1} of 8.</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
