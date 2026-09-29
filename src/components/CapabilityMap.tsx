import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent } from "react";
import { hierarchy, treemap } from "d3-hierarchy";
import { Maximize2, Minus, Plus, RotateCcw } from "lucide-react";
import type { Benchmark, Filters } from "../lib/catalog";
import { domainCounts, domainFor } from "../lib/catalog";
import { domains } from "../data/ontology";
import { prefersReducedMotion, useSlidingIndicator } from "../lib/motion";
import { SETTLING_ROWS, useFlip } from "../lib/flip";
import "./capability-map.css";
import { VisualPanelBoundary } from "./VisualPanelBoundary";

const BenchmarkGalaxy = lazy(() => import("./galaxy/BenchmarkGalaxy"));
type MapMode = "galaxy" | "network" | "treemap";

type Props = {
  items: Benchmark[];
  selected: string;
  domain: string;
  onSelect: (id: string) => void;
  onDomain: (id: string) => void;
  /** Why the view may be empty: the watchlist, or the reader's filters. */
  emptyReason?: "watchlist" | "filters";
  /** The reader's filters and watchlist, to count records under the other filters. */
  filters?: Filters;
  saved?: string[];
};
const anchors: Record<string, [number, number]> = {
  coding: [245, 175],
  agents: [490, 190],
  reasoning: [675, 120],
  knowledge: [805, 240],
  science: [475, 395],
  multimodal: [230, 365],
  language: [725, 365],
  safety: [650, 510],
  professional: [320, 520],
  retrieval: [855, 470],
  efficiency: [125, 510],
  robotics: [890, 115],
  mathematics: [485, 70],
  creative: [105, 310],
  unresolved: [920, 560],
};
const palette: Record<string, string> = {
  coding: "#5868b6",
  agents: "#9873b8",
  reasoning: "#438eac",
  knowledge: "#579d98",
  science: "#489b75",
  multimodal: "#c38a46",
  language: "#8c9e48",
  safety: "#bd6874",
  professional: "#6d8ca8",
  retrieval: "#62a49e",
  efficiency: "#a28c5d",
  robotics: "#90949e",
  mathematics: "#7c83b4",
  creative: "#c78361",
  unresolved: "#909090",
};
export const domainColor = (id: string) => palette[id] || "#888";
export function CapabilityMap({
  items,
  selected,
  domain,
  onSelect,
  onDomain,
}: Props) {
  const [mode, setMode] = useState<MapMode>(() => {
    const stored = new URLSearchParams(location.search).get("map");
    return stored === "network" || stored === "treemap" ? stored : "galaxy";
  });
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    params.set("map", mode);
    history.replaceState(
      null,
      "",
      `${location.pathname}?${params}${location.hash}`,
    );
  }, [mode]);
  const modeSwitch = useRef<HTMLDivElement>(null);
  useSlidingIndicator(modeSwitch, 'button[aria-pressed="true"]', mode);
  const [hover, setHover] = useState<string>("");
  const [zoom, setZoom] = useState(1);
  const [rovingRecord, setRovingRecord] = useState(selected);
  const [keyboardRecord, setKeyboardRecord] = useState("");
  const [rovingDomain, setRovingDomain] = useState(domain);
  const targetRefs = useRef(new Map<string, SVGGElement>());
  const keyboardHelpId = useId();
  const registerTarget = (key: string, element: SVGGElement | null) => {
    if (element) targetRefs.current.set(key, element);
    else targetRefs.current.delete(key);
  };
  const moveFocus = (
    event: KeyboardEvent<SVGGElement>,
    id: string,
    targets: { id: string; x: number; y: number }[],
    kind: "record" | "domain",
  ) => {
    const current = targets.find((target) => target.id === id);
    if (!current) return;
    let next: typeof current | undefined;
    if (event.key === "Home") next = targets[0];
    else if (event.key === "End") next = targets[targets.length - 1];
    else if (
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      const horizontal =
        event.key === "ArrowLeft" || event.key === "ArrowRight";
      const sign =
        event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      next = targets
        .filter(
          (target) =>
            target.id !== id &&
            (horizontal ? target.x - current.x : target.y - current.y) * sign >
              0.01,
        )
        .map((target) => ({
          target,
          distance:
            Math.hypot(target.x - current.x, target.y - current.y) +
            Math.abs(horizontal ? target.y - current.y : target.x - current.x) *
              0.6,
        }))
        .sort(
          (a, b) =>
            a.distance - b.distance || a.target.id.localeCompare(b.target.id),
        )[0]?.target;
    } else return;
    event.preventDefault();
    if (next) {
      if (kind === "record") setRovingRecord(next.id);
      else setRovingDomain(next.id);
      targetRefs.current
        .get(`${kind}:${next.id}`)
        ?.focus({ preventScroll: true });
    }
  };
  const groups = useMemo(
    () => [
      ...domainCounts(items, true),
      {
        id: "unresolved",
        label: "Unresolved identity",
        shortLabel: "Unresolved",
        color: "#909090",
        description: "Insufficient evidence for a capability assignment.",
        children: [],
        count: items.filter(
          (b) => b.classification.primaryDomain === "unresolved",
        ).length,
      },
    ],
    [items],
  );
  const nodes = useMemo(() => {
    const grouped = new Map<string, Benchmark[]>();
    items.forEach((b) => {
      const key = b.classification.primaryDomain;
      grouped.set(key, [...(grouped.get(key) || []), b]);
    });
    return [...grouped].flatMap(([id, records]) => {
      const [cx, cy] = anchors[id] || anchors.unresolved;
      return records.map((b, i) => {
        const angle = i * 2.399963;
        const r = Math.sqrt(i + 0.6) * 8.4;
        return {
          b,
          x: cx + Math.cos(angle) * r,
          y: cy + Math.sin(angle) * r * 0.8,
          cx,
          cy,
          color: domainColor(id),
        };
      });
    });
  }, [items]);
  const recordTargets = useMemo(
    () => nodes.map((n) => ({ id: n.b.id, x: n.x, y: n.y })),
    [nodes],
  );
  const recordTabStop = nodes.some((n) => n.b.id === rovingRecord)
    ? rovingRecord
    : nodes.some((n) => n.b.id === selected)
      ? selected
      : nodes[0]?.b.id;
  const active =
    nodes.find((n) => n.b.id === hover) ||
    nodes.find((n) => n.b.id === keyboardRecord) ||
    nodes.find((n) => n.b.id === selected);
  const tree = useMemo(() => {
    if (!groups.some((g) => g.count > 0)) return [];
    const root = hierarchy<{
      name: string;
      value?: number;
      children?: { name: string; value: number }[];
    }>({
      name: "atlas",
      children: groups
        .filter((g) => g.count > 0)
        .map((g) => ({ name: g.id, value: g.count })),
    })
      .sum((d) => d.value || 0)
      .sort((a, b) => (b.value || 0) - (a.value || 0));
    return treemap<{
      name: string;
      value?: number;
      children?: { name: string; value: number }[];
    }>()
      .size([1000, 530])
      .padding(5)
      .round(true)(root)
      .leaves();
  }, [groups]);
  const treeTargets = useMemo(
    () =>
      tree.map((n) => ({
        id: n.data.name,
        x: (n.x0 + n.x1) / 2,
        y: (n.y0 + n.y1) / 2,
      })),
    [tree],
  );
  const treeTabStop = treeTargets.some((n) => n.id === rovingDomain)
    ? rovingDomain
    : treeTargets[0]?.id;
  return (
    <section
      id="benchmark-universe"
      className={`panel map-panel ${mode === "galaxy" ? "galaxy-map-panel" : ""}`}
      aria-label="Interactive capability map"
    >
      <div className="panel-header">
        <div>
          <span className="panel-kicker">01 / CAPABILITY LANDSCAPE</span>
          <h2 className="panel-title">
            The benchmark universe
            <span className="live-point" />
          </h2>
        </div>
        <div
          className="segmented-control has-sliding-indicator"
          ref={modeSwitch}
          aria-label="Map visualization"
        >
          <button
            aria-pressed={mode === "galaxy"}
            onClick={() => setMode("galaxy")}
          >
            Galaxy 3D
          </button>
          <button
            aria-pressed={mode === "network"}
            onClick={() => setMode("network")}
          >
            Constellation
          </button>
          <button
            aria-pressed={mode === "treemap"}
            onClick={() => setMode("treemap")}
          >
            Treemap
          </button>
        </div>
      </div>
      {mode === "galaxy" ? (
        <div className="ontology-map galaxy-map-viewport">
          <VisualPanelBoundary fallbackLabel="Use the 2D map" onFallback={() => setMode("treemap")}>
          <Suspense
            fallback={
              <div className="galaxy-loading" role="status">
                <span className="galaxy-loading-orbit" aria-hidden="true" />
                <strong>Mapping the benchmark galaxy</strong>
                <span>
                  {items.length} catalog records · primary capability systems
                </span>
              </div>
            }
          >
            <BenchmarkGalaxy
              items={items}
              selected={selected}
              domain={domain}
              onSelect={onSelect}
              onDomain={onDomain}
              onInspect={async (id) => {
                onSelect(id);
                if (document.fullscreenElement) await document.exitFullscreen();
                requestAnimationFrame(() => {
                  const inspector = document.querySelector<HTMLElement>(
                    '[aria-label="Benchmark inspector"]',
                  );
                  inspector?.scrollIntoView({
                    behavior: prefersReducedMotion() ? "instant" : "smooth",
                    block: "start",
                  });
                  inspector?.focus({ preventScroll: true });
                });
              }}
            />
          </Suspense>
          </VisualPanelBoundary>
        </div>
      ) : (
        <>
          <div className="ontology-map">
            <div className="map-coordinate top-left">
              ONTOLOGY v1.0 <span>·</span> {items.length} ENTITIES
            </div>
            <div className="map-coordinate top-right">
              {domain
                ? (domainFor(domain)?.shortLabel || "Unresolved").toUpperCase()
                : "ALL DOMAINS"}{" "}
              / {mode === "network" ? "RELATION VIEW" : "PRIMARY MEMBERSHIP"}
            </div>
            <p id={keyboardHelpId} className="sr-only">
              Use arrow keys to move between records or treemap domains. Home
              and End move to the first and last item. Enter or Space opens the
              focused record or domain. Tab leaves the record group. Focus
              previews a record without changing the selection.
            </p>
            <svg
              className="map-svg"
              viewBox="0 0 1000 630"
              role="group"
              aria-describedby={keyboardHelpId}
              aria-label={`${items.length} catalog records grouped by primary capability. Select a domain label to filter, or a dot to inspect a record.`}
            >
              <defs>
                <pattern
                  id="map-grid"
                  width="24"
                  height="24"
                  patternUnits="userSpaceOnUse"
                >
                  <circle
                    cx="1"
                    cy="1"
                    r=".65"
                    fill="currentColor"
                    opacity=".14"
                  />
                </pattern>
                <radialGradient id="map-wash">
                  <stop offset="0%" stopColor="#e6ecf1" stopOpacity=".5" />
                  <stop offset="100%" stopColor="#f7f8f7" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="1000" height="630" fill="url(#map-grid)" />
              <ellipse
                cx="500"
                cy="300"
                rx="440"
                ry="270"
                fill="url(#map-wash)"
              />
              {mode === "network" ? (
                <g
                  transform={`translate(${500 - 500 * zoom} ${310 - 310 * zoom}) scale(${zoom})`}
                  className="map-transform"
                >
                  {groups
                    .filter((g) => g.count > 0)
                    .map((g) => {
                      const [x, y] = anchors[g.id];
                      return (
                        <g key={g.id} className="map-cluster">
                          <circle
                            cx={x}
                            cy={y}
                            r={Math.max(24, Math.sqrt(g.count) * 8.3 + 10)}
                            fill={domainColor(g.id)}
                            opacity=".035"
                          />
                          <circle
                            cx={x}
                            cy={y}
                            r={Math.max(26, Math.sqrt(g.count) * 8.3 + 12)}
                            fill="none"
                            stroke={domainColor(g.id)}
                            strokeDasharray="2 6"
                            opacity=".18"
                          />
                        </g>
                      );
                    })}
                  {nodes
                    .filter((_, i) => i % 3 === 0)
                    .map((n) => (
                      <line
                        key={n.b.id}
                        x1={n.cx}
                        y1={n.cy}
                        x2={n.x}
                        y2={n.y}
                        stroke={n.color}
                        strokeWidth=".6"
                        opacity=".12"
                      />
                    ))}
                  {active?.b.classification.domains
                    .filter(
                      (id) => id !== active.b.classification.primaryDomain,
                    )
                    .map((id) => {
                      const [x, y] = anchors[id] || anchors.unresolved;
                      return (
                        <path
                          // Keyed by the selected record too, so every edge of
                          // a new selection fades in together rather than a
                          // shared domain's edge jumping to the new start.
                          key={`${active.b.id}:${id}`}
                          className="relationship-edge"
                          d={`M${active.x},${active.y} Q${(active.x + x) / 2},${Math.min(active.y, y) - 70} ${x},${y}`}
                          fill="none"
                          stroke={active.color}
                          strokeWidth="1.4"
                          strokeDasharray="5 5"
                        />
                      );
                    })}
                  {nodes.map((n) => (
                    <g
                      key={n.b.id}
                      className={`map-node ${selected === n.b.id ? "is-selected" : ""}`}
                      role="button"
                      ref={(element) =>
                        registerTarget(`record:${n.b.id}`, element)
                      }
                      tabIndex={recordTabStop === n.b.id ? 0 : -1}
                      aria-label={`Inspect ${n.b.name}`}
                      aria-pressed={selected === n.b.id}
                      aria-describedby={keyboardHelpId}
                      onClick={() => {
                        setRovingRecord(n.b.id);
                        onSelect(n.b.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelect(n.b.id);
                        } else moveFocus(e, n.b.id, recordTargets, "record");
                      }}
                      onMouseEnter={() => setHover(n.b.id)}
                      onMouseLeave={() => setHover("")}
                      onFocus={() => {
                        setRovingRecord(n.b.id);
                        setKeyboardRecord(n.b.id);
                        setHover("");
                      }}
                      onBlur={() => setKeyboardRecord("")}
                    >
                      <circle cx={n.x} cy={n.y} r="7" fill="transparent" />
                      {keyboardRecord === n.b.id && (
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r="11"
                          fill="none"
                          stroke="var(--text-primary)"
                          strokeWidth="2"
                          strokeDasharray="2 2"
                        />
                      )}
                      {selected === n.b.id && (
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r="8"
                          fill="none"
                          stroke={n.color}
                          strokeWidth="1.4"
                        />
                      )}
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={selected === n.b.id ? 4 : 2.65}
                        fill={
                          n.b.verification_status === "report-only"
                            ? "var(--surface)"
                            : n.color
                        }
                        stroke={n.color}
                        strokeWidth="1"
                        opacity={hover && hover !== n.b.id ? 0.52 : 0.85}
                      />
                      <title>
                        {n.b.name} · {n.b.kind} · {n.b.verification_status}
                      </title>
                    </g>
                  ))}
                  {groups
                    .filter((g) => g.count > 0)
                    .map((g) => {
                      const [x, y] = anchors[g.id];
                      const r = Math.sqrt(g.count) * 8.4 * 0.8;
                      return (
                        <g
                          key={g.id}
                          className="cluster-label"
                          role="button"
                          tabIndex={0}
                          aria-label={`Explore ${g.label}: ${g.count} primary records in view; opens all assigned records`}
                          onClick={() => onDomain(g.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onDomain(g.id);
                            }
                          }}
                          transform={`translate(${x} ${y + r + 23})`}
                        >
                          <rect
                            x={-g.shortLabel.length * 4.2 - 18}
                            y="-13"
                            width={g.shortLabel.length * 8.4 + 36}
                            height="27"
                            rx="3"
                            fill="var(--map-label-bg, #f9faf8)"
                            opacity=".94"
                          />
                          <text
                            textAnchor="middle"
                            className="map-label"
                            fill="var(--text-primary)"
                          >
                            {g.shortLabel.toUpperCase()}
                            <tspan dx="7" fill={domainColor(g.id)}>
                              {g.count}
                            </tspan>
                          </text>
                        </g>
                      );
                    })}
                </g>
              ) : (
                <g transform="translate(0 50)">
                  {tree.map((n) => {
                    const g = groups.find((d) => d.id === n.data.name)!;
                    return (
                      <g
                        key={g.id}
                        className="treemap-group"
                        ref={(element) =>
                          registerTarget(`domain:${g.id}`, element)
                        }
                        tabIndex={treeTabStop === g.id ? 0 : -1}
                        role="button"
                        aria-describedby={keyboardHelpId}
                        aria-label={`Explore ${g.label}: ${g.count} primary records in view; opens all assigned records`}
                        onFocus={() => setRovingDomain(g.id)}
                        onClick={() => onDomain(g.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onDomain(g.id);
                          } else moveFocus(e, g.id, treeTargets, "domain");
                        }}
                      >
                        <rect
                          x={n.x0}
                          y={n.y0}
                          width={n.x1 - n.x0}
                          height={n.y1 - n.y0}
                          rx="3"
                          fill={domainColor(g.id)}
                          fillOpacity=".1"
                          stroke={domainColor(g.id)}
                          strokeOpacity=".3"
                        />
                        <text
                          x={n.x0 + 15}
                          y={n.y0 + 27}
                          className="treemap-label"
                          fill="var(--text-primary)"
                        >
                          {g.shortLabel}
                        </text>
                        <text
                          x={n.x0 + 15}
                          y={n.y0 + 63}
                          className="treemap-count"
                          fill={domainColor(g.id)}
                        >
                          {g.count}
                        </text>
                        {n.x1 - n.x0 > 150 && n.y1 - n.y0 > 95 && (
                          <text
                            x={n.x0 + 15}
                            y={n.y0 + 85}
                            className="map-count"
                            fill="var(--text-secondary)"
                          >
                            CATALOG RECORDS
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              )}
            </svg>
            {items.length === 0 && (
              <div
                className="empty-state map-empty-state"
                role="status"
                style={{
                  position: "absolute",
                  inset: "25% 10% auto",
                  pointerEvents: "none",
                }}
              >
                <strong>No records in this view</strong>
                <p>Clear filters or choose another capability.</p>
              </div>
            )}
            {active && mode === "network" && (
              <div className="map-tooltip" role="status">
                <span
                  className="legend-dot"
                  style={{ background: active.color }}
                />
                <strong>{active.b.name}</strong>
                <span>{active.b.kind}</span>
              </div>
            )}
            <div className="map-controls">
              <button
                className="icon-button"
                aria-label="Zoom out"
                disabled={zoom <= 0.8 || mode === "treemap"}
                onClick={() => setZoom((z) => Math.max(0.8, z - 0.15))}
              >
                <Minus size={14} />
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                className="icon-button"
                aria-label="Zoom in"
                disabled={zoom >= 1.6 || mode === "treemap"}
                onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))}
              >
                <Plus size={14} />
              </button>
              <button
                className="icon-button"
                aria-label="Reset map zoom"
                onClick={() => setZoom(1)}
              >
                <Maximize2 size={14} />
              </button>
            </div>
            <div className="map-hint">
              <span>↳</span> Arrow keys navigate · Enter opens · Tab moves on.
              Distance does not measure similarity.
            </div>
          </div>
          <div className="map-footer">
            <span>
              <span className="legend-dot" style={{ background: "#778691" }} />{" "}
              1 point = 1 record · cluster counts = primary assignments
            </span>
            <span>○ Report only · dashed link = secondary capability</span>
            <button
              className="text-button"
              onClick={() => {
                onDomain("");
                setZoom(1);
              }}
            >
              <RotateCcw size={12} /> Reset view
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function MiniDomainBars({
  items,
  onDomain,
}: {
  items: Benchmark[];
  onDomain: (id: string) => void;
  /** The reader's filters and watchlist, to count records under the other filters. */
  filters?: Filters;
  saved?: string[];
}) {
  const rows = domainCounts(items, true)
    .sort((a, b) => b.count - a.count)
    .filter((d) => d.count > 0);
  const max = Math.max(1, ...rows.map((d) => d.count));
  const list = useRef<HTMLDivElement>(null);
  // When filtering reorders the domains, each row glides to its new rank
  // by domain id instead of another domain's row taking its place.
  useFlip(list, rows.map((d) => d.id).join(" "), SETTLING_ROWS);
  // Bar lengths are relative to the largest domain. When that reference
  // changes, the bars take their new lengths at once: a glide would pass
  // through lengths that belong to neither scale. Counts on the same scale
  // still glide.
  const scale = useRef(max);
  const rescaled = scale.current !== max;
  useEffect(() => {
    scale.current = max;
  });
  return (
    <div
      className="mini-domain-bars"
      ref={list}
      data-rescaled={rescaled || undefined}
    >
      {rows.map((d) => (
        <button
          key={d.id}
          data-flip={d.id}
          onClick={() => onDomain(d.id)}
          aria-label={`Explore ${d.label}`}
        >
          <span>{d.shortLabel}</span>
          <span className="mini-bar-track">
            <span
              style={{
                width: `${(d.count / max) * 100}%`,
                background: domainColor(d.id),
              }}
            />
          </span>
          <strong>{d.count}</strong>
        </button>
      ))}
    </div>
  );
}

export function DomainLegend({ onDomain }: { onDomain: (id: string) => void }) {
  return (
    <div className="map-legend">
      {domains.map((d) => (
        <button
          key={d.id}
          className="legend-item"
          onClick={() => onDomain(d.id)}
        >
          <span
            className="legend-dot"
            style={{ background: domainColor(d.id) }}
          />
          {d.shortLabel}
        </button>
      ))}
    </div>
  );
}
