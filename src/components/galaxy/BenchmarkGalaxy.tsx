import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Compass,
  Crosshair,
  Maximize2,
  Minimize2,
  Minus,
  Orbit,
  Pause,
  Plus,
  RotateCcw,
  Search,
  Telescope,
} from "lucide-react";
import type { Benchmark } from "../../lib/catalog";
import {
  benchmarks,
  domainFor,
  evidenceLabels,
  safeUrl,
} from "../../lib/catalog";
import { buildGalaxyLayout } from "../../lib/galaxyLayout";
import { createGalaxyScene } from "./createGalaxyScene";
import type { GalaxyScene } from "./createGalaxyScene";
import "./galaxy.css";

interface Props {
  items: Benchmark[];
  selected: string;
  domain: string;
  onSelect: (id: string) => void;
  onDomain: (id: string) => void;
  onInspect?: (id: string) => void;
}

const layout = buildGalaxyLayout(benchmarks);

export default function BenchmarkGalaxy({
  items,
  selected,
  domain,
  onSelect,
  onDomain,
  onInspect,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const scene = useRef<GalaxyScene | null>(null);
  const current = useRef({ items, selected, domain, onSelect, onDomain });
  current.current = { items, selected, domain, onSelect, onDomain };
  const [state, setState] = useState<"loading" | "ready" | "fallback">(
    "loading",
  );
  const [orbiting, setOrbiting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenMessage, setFullscreenMessage] = useState("");
  const helpId = useId();
  const searchResults = useMemo(() => {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return items
      .filter((item) =>
        words.every((word) =>
          `${item.id} ${item.name} ${item.family}`.toLowerCase().includes(word),
        ),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, query]);
  const systems = useMemo(
    () =>
      layout.systems.map((system) => ({
        ...system,
        visibleCount: items.filter(
          (item) => item.classification.primaryDomain === system.id,
        ).length,
      })),
    [items],
  );
  const record = items.find((item) => item.id === selected);
  const hoveredRecord = items.find((item) => item.id === hovered);
  const sourceUrl = record
    ? safeUrl(record.canonical_url) || safeUrl(record.evidence_url)
    : null;
  const reportCount = items.filter(
    (item) => item.verification_status === "report-only",
  ).length;

  useEffect(() => {
    if (!host.current || !labels.current || !root.current) return;
    let live = true;
    try {
      scene.current = createGalaxyScene({
        host: host.current,
        labels: labels.current,
        telemetry: root.current,
        layout,
        initial: current.current,
        onSelect: (id) => current.current.onSelect(id),
        onDomain: (id) => current.current.onDomain(id),
        onHover: (id) => {
          if (live) setHovered(id);
        },
        onReady: () => {
          if (live) setState("ready");
        },
        onFallback: () => {
          if (live) setState("fallback");
        },
        onOrbitChange: (value) => {
          if (live) setOrbiting(value);
        },
      });
    } catch {
      setState("fallback");
    }
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReducedMotion(motion.matches);
    const onFullscreen = () =>
      setFullscreen(document.fullscreenElement === root.current);
    motion.addEventListener("change", onMotion);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      live = false;
      scene.current?.dispose();
      scene.current = null;
      motion.removeEventListener("change", onMotion);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);

  useEffect(() => {
    scene.current?.update({ items, selected, domain });
  }, [items, selected, domain]);

  const choose = (id: string) => {
    onSelect(id);
    scene.current?.focus(id);
  };
  const toggleFullscreen = async () => {
    try {
      setFullscreenMessage("");
      if (document.fullscreenElement === root.current)
        await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      setFullscreenMessage(
        "Fullscreen is unavailable in this browser. All galaxy controls remain available here.",
      );
    }
  };

  return (
    <div
      className="benchmark-galaxy"
      ref={root}
      data-testid="galaxy-scene"
      data-state={state}
      data-count={items.length}
      data-selected={selected}
      data-reduced-motion={String(reducedMotion)}
    >
      <div className="galaxy-masthead">
        <div className="galaxy-masthead-title">
          <Orbit size={22} strokeWidth={1.3} />
          <div>
            <span>Deep field / Ontology atlas</span>
            <strong>{items.length} benchmark planets</strong>
          </div>
        </div>
        <div className="galaxy-totals">
          <strong>
            {systems.filter((system) => system.visibleCount > 0).length}
            <span>star systems</span>
          </strong>
          <i />
          <strong>
            {reportCount}
            <span>report only</span>
          </strong>
        </div>
      </div>
      <div className="galaxy-viewport">
        <div
          className="galaxy-canvas"
          ref={host}
          tabIndex={state === "ready" ? 0 : -1}
          role="group"
          aria-label="Galaxy camera controls"
          aria-describedby={helpId}
          onKeyDown={(event) => {
            const key = event.key;
            if (
              [
                "ArrowLeft",
                "ArrowRight",
                "ArrowUp",
                "ArrowDown",
                "+",
                "=",
                "-",
                "Home",
              ].includes(key)
            ) {
              event.preventDefault();
              if (key === "Home") scene.current?.reset();
              else if (key === "+" || key === "=") scene.current?.zoom(0.8);
              else if (key === "-") scene.current?.zoom(1.25);
              else
                scene.current?.rotate(
                  key === "ArrowLeft" ? -0.2 : key === "ArrowRight" ? 0.2 : 0,
                  key === "ArrowUp" ? -0.16 : key === "ArrowDown" ? 0.16 : 0,
                );
            }
          }}
        />
        <div
          ref={labels}
          className="galaxy-labels"
          aria-label="Star system labels"
        />
        <div className="galaxy-field-tag">
          <span className="galaxy-status-dot" />
          {state === "ready"
            ? "Spatial explorer"
            : state === "loading"
              ? "Mapping the atlas"
              : "Catalog access"}
        </div>
        <div className="galaxy-compass" aria-hidden="true">
          <Compass size={26} strokeWidth={1} />
          <span>3D</span>
        </div>
        <div className="galaxy-stage-hint">
          <span>Drag to orbit</span>
          <span>Select a planet to inspect</span>
        </div>
        {hoveredRecord && (
          <div className="galaxy-hover" role="status">
            <span
              style={{
                background: domainFor(
                  hoveredRecord.classification.primaryDomain,
                )?.color,
              }}
            />
            <strong>{hoveredRecord.name}</strong>
            <small>
              {hoveredRecord.id} ·{" "}
              {evidenceLabels[hoveredRecord.verification_status] ||
                hoveredRecord.verification_status}
            </small>
          </div>
        )}
        {state !== "ready" && (
          <div className="galaxy-scene-message" role="status">
            <Telescope size={38} strokeWidth={1} />
            <strong>
              {state === "loading"
                ? "Charting the benchmark galaxy"
                : "3D rendering is unavailable"}
            </strong>
            <p>
              {state === "loading"
                ? "Placing each catalog record in its primary capability system."
                : "Use the searchable planet selector below, or switch to Constellation or Treemap. Every benchmark remains accessible."}
            </p>
          </div>
        )}
        {state === "ready" && items.length === 0 && (
          <div className="galaxy-scene-message" role="status">
            <Telescope size={38} strokeWidth={1} />
            <strong>No planets in this view</strong>
            <p>
              Clear the current filters to return to the full benchmark galaxy.
            </p>
          </div>
        )}
      </div>
      <div className="galaxy-control-bar">
        <div className="galaxy-camera-actions">
          <button
            type="button"
            className="galaxy-action galaxy-focus-action"
            onClick={() => scene.current?.focus(selected)}
            disabled={state !== "ready" || !record}
            aria-label={
              record ? `Focus planet: ${record.name}` : "Focus planet"
            }
          >
            <Crosshair size={16} />
            <span>Focus planet</span>
          </button>
          <button
            type="button"
            className="galaxy-action"
            onClick={() => scene.current?.reset()}
            disabled={state !== "ready"}
            aria-label="Overview: reset galaxy view"
          >
            <RotateCcw size={15} />
            <span>Overview</span>
          </button>
          <div className="galaxy-zoom-actions">
            <button
              type="button"
              className="galaxy-action galaxy-icon-action"
              aria-label="Zoom out of galaxy"
              disabled={state !== "ready"}
              onClick={() => scene.current?.zoom(1.25)}
            >
              <Minus size={17} />
            </button>
            <button
              type="button"
              className="galaxy-action galaxy-icon-action"
              aria-label="Zoom into galaxy"
              disabled={state !== "ready"}
              onClick={() => scene.current?.zoom(0.8)}
            >
              <Plus size={17} />
            </button>
          </div>
        </div>
        <div className="galaxy-play-actions">
          <button
            type="button"
            className="galaxy-action"
            disabled={reducedMotion || state !== "ready"}
            title={
              reducedMotion
                ? "Auto-orbit is disabled by your reduced-motion preference"
                : undefined
            }
            aria-pressed={orbiting}
            aria-label={orbiting ? "Pause auto-orbit" : "Start auto-orbit"}
            onClick={() => scene.current?.setOrbit(!orbiting)}
          >
            {orbiting ? <Pause size={15} /> : <Orbit size={16} />}
            <span>{orbiting ? "Pause orbit" : "Auto-orbit"}</span>
          </button>
          {document.fullscreenEnabled && (
            <button
              type="button"
              className="galaxy-action galaxy-icon-action"
              aria-label={
                fullscreen
                  ? "Exit galaxy fullscreen"
                  : "Expand galaxy fullscreen"
              }
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}
        </div>
      </div>
      <div className="galaxy-navigation">
        <label className="galaxy-search">
          <span>Find a planet</span>
          <div>
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, family or ID…"
              aria-label="Search galaxy records"
            />
          </div>
        </label>
        <label>
          <span>
            Benchmark planet <small>{searchResults.length} available</small>
          </span>
          <select
            aria-label="Choose a benchmark planet"
            value={
              searchResults.some((item) => item.id === selected) ? selected : ""
            }
            disabled={!searchResults.length}
            onChange={(event) => choose(event.target.value)}
          >
            {!searchResults.some((item) => item.id === selected) && (
              <option value="" disabled>
                {searchResults.length
                  ? "Choose a matching planet"
                  : "No matching planets"}
              </option>
            )}
            {searchResults.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Primary star system</span>
          <select
            aria-label="Choose a star system"
            value={domain}
            onChange={(event) => onDomain(event.target.value)}
          >
            <option value="">All star systems</option>
            {systems.map((system) => (
              <option value={system.id} key={system.id}>
                {system.shortLabel} · {system.visibleCount} primary
              </option>
            ))}
          </select>
        </label>
      </div>
      {query && searchResults.length === 0 && (
        <p className="galaxy-search-empty" role="status">
          No matching planets. Try a benchmark name or catalog ID.
        </p>
      )}
      <div
        className="galaxy-selected-detail"
        data-testid="galaxy-selected-detail"
      >
        <div
          className="galaxy-selected-icon"
          style={
            {
              "--planet-color": record
                ? domainFor(record.classification.primaryDomain)?.color
                : "#a7bed1",
            } as React.CSSProperties
          }
        >
          <span />
          <i />
        </div>
        <div className="galaxy-record-name">
          <span>
            {record
              ? `${record.id} / ${domainFor(record.classification.primaryDomain)?.shortLabel || "Unresolved"}`
              : "PLANET INSPECTOR"}
          </span>
          <strong>
            {record?.name ||
              (items.length
                ? "Choose a benchmark planet"
                : "No benchmark selected")}
          </strong>
          <p>
            {record
              ? `${record.kind} · ${evidenceLabels[record.verification_status] || record.verification_status}`
              : "Search or select a visible record to explore its capability and evidence."}
          </p>
          {record && record.classification.domains.length > 1 && (
            <p className="galaxy-secondary-domains">
              Also assigned:{" "}
              {record.classification.domains
                .filter((id) => id !== record.classification.primaryDomain)
                .map((id) => domainFor(id)?.shortLabel || id)
                .join(" · ")}
            </p>
          )}
        </div>
        {record && (
          <div className="galaxy-record-actions">
            {onInspect && (
              <button
                type="button"
                className="galaxy-action"
                onClick={() => onInspect(record.id)}
              >
                Record details <ArrowUpRight size={15} />
              </button>
            )}
            {sourceUrl && (
              <a
                className="galaxy-action"
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {record.verification_status === "report-only"
                  ? "Source report"
                  : "Source evidence"}
                <ArrowUpRight size={15} />
              </a>
            )}
          </div>
        )}
      </div>
      <div className="galaxy-legend">
        <span>
          <i className="galaxy-legend-planet" />1 planet = 1 catalog record
        </span>
        <span>
          <i className="galaxy-legend-ring" />
          Ring + wireframe = report only
        </span>
        <span>
          <i className="galaxy-legend-link" />
          Dashed arc = secondary capability
        </span>
      </div>
      <p className="galaxy-method-note" id={helpId}>
        Systems group primary capabilities. Position, depth and size are
        schematic; they do not measure scores or similarity. Arrow keys orbit ·
        + / − zoom · Home resets.
      </p>
      {fullscreenMessage && (
        <p className="galaxy-method-note" role="status">
          {fullscreenMessage}
        </p>
      )}
    </div>
  );
}
