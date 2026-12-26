import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUpRight,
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
import { domains } from "../../data/ontology";
import { buildGalaxyLayout } from "../../lib/galaxyLayout";
import type { GalaxySystem } from "../../lib/galaxyLayout";
import { useReducedMotion } from "../../lib/motion";
import { CountValue } from "../CountValue";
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
  /** Why the view can be empty: the reader's filters, or an empty watchlist. */
  emptyReason?: "watchlist" | "filters";
}

const layout = buildGalaxyLayout(benchmarks);
const resolvedIds = new Set<string>(domains.map((domain) => domain.id));
/** Systems that hold at least one catalog record; the index lists every one. */
const catalogSystems = layout.systems.filter((system) => system.count > 0);

const plural = (count: number, one: string, many: string) =>
  count === 1 ? one : many;

/**
 * The planet selector's records and options for a set of records and a
 * search, kept outside the component. The galaxy's first render can be
 * started over many times before it commits (while it loads, other
 * arrivals on the page update, and each restart runs the component again
 * with no hook state yet): sorting the names and building one option per
 * record happens once per records and search, not once per attempt.
 */
let planetList: {
  items: Benchmark[];
  query: string;
  results: Benchmark[];
  options: React.ReactElement[];
} | null = null;
function planetOptions(items: Benchmark[], query: string) {
  if (planetList?.items === items && planetList.query === query)
    return planetList;
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = items
    .filter((item) =>
      words.every((word) =>
        `${item.id} ${item.name} ${item.family}`.toLowerCase().includes(word),
      ),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  // One text child per option: the browser sets it as the option's text.
  const options = results.map((item) => (
    <option key={item.id} value={item.id}>
      {`${item.name} · ${item.id}`}
    </option>
  ));
  planetList = { items, query, results, options };
  return planetList;
}

/**
 * Records in view by primary capability (counts of records, never
 * scores), in one pass over the records; kept for the same records like
 * the planet list above.
 */
let systemCounts: {
  items: Benchmark[];
  systems: (GalaxySystem & {
    resolved: boolean;
    visibleCount: number;
    reportOnly: number;
  })[];
} | null = null;
function countSystems(items: Benchmark[]) {
  if (systemCounts?.items === items) return systemCounts.systems;
  const primary = new Map<string, number>();
  const reportOnly = new Map<string, number>();
  for (const item of items) {
    const id = item.classification.primaryDomain;
    primary.set(id, (primary.get(id) ?? 0) + 1);
    if (item.verification_status === "report-only")
      reportOnly.set(id, (reportOnly.get(id) ?? 0) + 1);
  }
  const systems = layout.systems.map((system) => ({
    ...system,
    resolved: resolvedIds.has(system.id),
    visibleCount: primary.get(system.id) ?? 0,
    reportOnly: reportOnly.get(system.id) ?? 0,
  }));
  systemCounts = { items, systems };
  return systems;
}

export default function BenchmarkGalaxy({
  items,
  selected,
  domain,
  onSelect,
  onDomain,
  onInspect,
  emptyReason = "filters",
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLSpanElement>(null);
  const echo = useRef<HTMLSpanElement>(null);
  const scene = useRef<GalaxyScene | null>(null);
  const current = useRef({ items, selected, domain, onSelect, onDomain });
  current.current = { items, selected, domain, onSelect, onDomain };
  const [state, setState] = useState<"loading" | "ready" | "fallback">(
    "loading",
  );
  const [orbiting, setOrbiting] = useState(false);
  // The scene follows the same preference itself (it stops orbit and camera
  // flights); this copy only labels and disables the orbit control.
  const reducedMotion = useReducedMotion();
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenMessage, setFullscreenMessage] = useState("");
  const helpId = useId();
  const indexId = useId();
  const { results: searchResults, options: planetChoices } = planetOptions(
    items,
    query,
  );
  // Every count here is a count of catalog records in view, by primary
  // capability: records are counted, never scores.
  const systems = countSystems(items);
  const systemsInView = systems.filter(
    (system) => system.resolved && system.visibleCount > 0,
  ).length;
  const unresolvedInView = systems
    .filter((system) => !system.resolved)
    .reduce((total, system) => total + system.visibleCount, 0);
  const indexed = catalogSystems.map(
    (entry) => systems.find((system) => system.id === entry.id)!,
  );
  const record = items.find((item) => item.id === selected);
  const hoveredRecord = items.find((item) => item.id === hovered);
  const sourceUrl = record
    ? safeUrl(record.canonical_url) || safeUrl(record.evidence_url)
    : null;
  const filteredSystem = domain
    ? systems.find((system) => system.id === domain)
    : undefined;
  // The system selector offers what the index lists: each capability system
  // with catalog records (and the current filter, should it name one with
  // none), then the unresolved records apart, never as a capability.
  const selectable = systems.filter(
    (system) =>
      system.resolved &&
      (catalogSystems.some((entry) => entry.id === system.id) ||
        system.id === domain),
  );
  const unresolved = systems.find((system) => !system.resolved);
  // Under any filter the select's counts are the records in view, and say
  // so: choosing a system shows its own records, which can be more.
  const inView = items.length !== layout.planets.length ? " in view" : "";

  useEffect(() => {
    if (
      !host.current ||
      !labels.current ||
      !place.current ||
      !echo.current ||
      !root.current
    )
      return;
    let live = true;
    try {
      scene.current = createGalaxyScene({
        host: host.current,
        labels: labels.current,
        place: place.current,
        echo: echo.current,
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
    const onFullscreen = () =>
      setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      live = false;
      scene.current?.dispose();
      scene.current = null;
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

  // The masthead names what is drawn: every planet, or the planets a
  // capability filter keeps (all its assigned records, of which the primary
  // ones sit in its own system).
  const headline = (
    <>
      <CountValue as="span" value={items.length} changes="swap" from={10} />{" "}
      {filteredSystem?.resolved
        ? `${plural(items.length, "planet", "planets")} assigned to ${filteredSystem.shortLabel} (${filteredSystem.visibleCount} primary)`
        : filteredSystem
          ? `unresolved ${plural(items.length, "record", "records")}`
          : `benchmark ${plural(items.length, "planet", "planets")}`}
    </>
  );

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
          <span className="galaxy-kicker">Ontology atlas</span>
          <strong className="galaxy-headline">{headline}</strong>
        </div>
        <p className="galaxy-totals">
          {filteredSystem && !filteredSystem.resolved ? (
            <span>No capability system · drawn apart, with no sun</span>
          ) : (
            <span>
              {filteredSystem ? "in " : ""}
              <strong>{systemsInView}</strong>{" "}
              {plural(systemsInView, "capability system", "capability systems")}
            </span>
          )}
          {unresolvedInView > 0 && filteredSystem?.resolved !== false && (
            <>
              <i aria-hidden="true">·</i>
              <span>
                <strong>{unresolvedInView}</strong> unresolved{" "}
                {plural(unresolvedInView, "record", "records")}
              </span>
            </>
          )}
        </p>
      </div>
      {/* The field: a stage for the canvas between two rails of the same
          ground. The stage's own words live in the rails, outside the
          canvas, so no planet can ever pass beneath them. */}
      <div className="galaxy-viewport">
        <div className="galaxy-stage-rail" data-rail="top">
          <span className="galaxy-field-tag" data-state={state}>
            <span className="galaxy-status-dot" aria-hidden="true" />
            {state === "ready"
              ? "Spatial explorer"
              : state === "loading"
                ? "Mapping the atlas"
                : "Catalog access"}
          </span>
          {/* Written by the scene: the system the camera is inside, when
              one fills the view and its name has no room on the field. */}
          <span
            className="galaxy-camera-place"
            ref={place}
            aria-hidden="true"
          />
        </div>
        <div className="galaxy-stage">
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
            role="group"
            aria-label="Capability system labels"
          />
        </div>
        {/* One slot for the stage's own words: the hint at rest, the hovered
            planet while the pointer is on one. The hover card is a visual
            echo only; selecting a planet is what gets announced. */}
        <div className="galaxy-stage-rail" data-rail="bottom">
          {/* Written by the scene: the selected name, when it has no room
              on the field (the selection itself is announced below). */}
          <span
            className="galaxy-selected-echo"
            ref={echo}
            aria-hidden="true"
          />
          {hoveredRecord ? (
            <div
              className="galaxy-hover"
              aria-hidden="true"
              key={hoveredRecord.id}
            >
              <span
                style={{
                  background:
                    domainFor(hoveredRecord.classification.primaryDomain)
                      ?.color ?? "#847f7a",
                }}
              />
              <strong>{hoveredRecord.name}</strong>
              <small>
                {hoveredRecord.id} ·{" "}
                {evidenceLabels[hoveredRecord.verification_status] ||
                  hoveredRecord.verification_status}
              </small>
            </div>
          ) : (
            <p className="galaxy-hint" key="hint">
              <span className="galaxy-hint-fine">
                Drag to orbit · Select a planet to inspect
              </span>
              <span className="galaxy-hint-coarse">
                Use two fingers to turn the galaxy
              </span>
            </p>
          )}
        </div>
        {state !== "ready" && (
          <div className="galaxy-scene-message" role="status">
            <Telescope size={34} strokeWidth={1} aria-hidden="true" />
            <strong>
              {state === "loading"
                ? "Charting the benchmark galaxy"
                : "3D rendering is unavailable"}
            </strong>
            <p>
              {state === "loading"
                ? "Placing each catalog record in its primary capability system."
                : "Use the searchable planet selector below, or switch to Constellation or Honeycomb. Every benchmark remains accessible."}
            </p>
          </div>
        )}
        {state === "ready" && items.length === 0 && (
          <div className="galaxy-scene-message" role="status">
            <Telescope size={34} strokeWidth={1} aria-hidden="true" />
            {emptyReason === "watchlist" ? (
              <>
                <strong>Your watchlist is empty</strong>
                <p>Save a record with the bookmark in its inspector.</p>
              </>
            ) : (
              <>
                <strong>No planets in this view</strong>
                <p>
                  Clear the current filters to return to the full benchmark
                  galaxy.
                </p>
              </>
            )}
          </div>
        )}
      </div>
      <div className="galaxy-control-bar">
        <div className="galaxy-camera-actions">
          <button
            type="button"
            className="galaxy-action"
            onClick={() => scene.current?.focus(selected)}
            disabled={state !== "ready" || !record}
            aria-label="Focus selected planet"
          >
            <Crosshair size={16} aria-hidden="true" />
            <span>Focus planet</span>
          </button>
          <button
            type="button"
            className="galaxy-action"
            onClick={() => scene.current?.reset()}
            disabled={state !== "ready"}
            aria-label="Reset galaxy view"
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>Overview</span>
          </button>
        </div>
        <div className="galaxy-zoom-actions">
          <button
            type="button"
            className="galaxy-action galaxy-icon-action"
            aria-label="Zoom out of galaxy"
            disabled={state !== "ready"}
            onClick={() => scene.current?.zoom(1.25)}
          >
            <Minus size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="galaxy-action galaxy-icon-action"
            aria-label="Zoom into galaxy"
            disabled={state !== "ready"}
            onClick={() => scene.current?.zoom(0.8)}
          >
            <Plus size={17} aria-hidden="true" />
          </button>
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
            {orbiting ? (
              <Pause size={15} aria-hidden="true" />
            ) : (
              <Orbit size={16} aria-hidden="true" />
            )}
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
              {fullscreen ? (
                <Minimize2 size={16} aria-hidden="true" />
              ) : (
                <Maximize2 size={16} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>
      {/* The list equivalent of the scene: every system with records is
          reachable here, whatever the camera shows or hides. */}
      <section className="galaxy-systems" aria-labelledby={indexId}>
        <div className="galaxy-systems-head">
          <h3 id={indexId}>Capability systems</h3>
          <p>Records in view by primary capability · a count, not a ranking</p>
        </div>
        <ol className="galaxy-systems-index" role="list">
          {indexed.map((system) => {
            const pressed = domain === system.id;
            return (
              <li
                key={system.id}
                className={
                  system.resolved ? undefined : "galaxy-systems-unresolved"
                }
              >
                <button
                  type="button"
                  aria-pressed={pressed}
                  data-system={system.id}
                  data-empty={system.visibleCount === 0 || undefined}
                  onClick={() => onDomain(pressed ? "" : system.id)}
                  style={
                    { "--system-color": system.color } as React.CSSProperties
                  }
                >
                  <i aria-hidden="true" />
                  <span className="galaxy-system-name">
                    {system.resolved ? system.shortLabel : "Unresolved"}
                  </span>
                  <span className="sr-only"> · </span>
                  {/* Each phrase stays whole; a narrow row breaks between
                      phrases, never inside "report-only". */}
                  <span className="galaxy-system-count">
                    {system.resolved ? (
                      <>
                        <span>
                          <b>{system.visibleCount}</b> primary
                        </span>
                        {system.reportOnly > 0 && (
                          <>
                            {" "}
                            <span>
                              <span className="galaxy-count-sep">· </span>
                              <b>{system.reportOnly}</b> report only
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span>
                          <b>{system.visibleCount}</b>{" "}
                          {plural(system.visibleCount, "record", "records")}
                        </span>{" "}
                        <span>
                          <span className="galaxy-count-sep">· </span>no
                          capability
                        </span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      <div className="galaxy-navigation">
        <label className="galaxy-search">
          <span>Find a planet</span>
          <div>
            <Search size={16} aria-hidden="true" />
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
            {planetChoices}
          </select>
        </label>
        <label>
          <span>Capability system</span>
          {/* Each capability system is drawn as a star system; the name
              says both, and the method note below defines the drawing. */}
          <select
            aria-label="Choose a star system (capability system)"
            value={domain}
            onChange={(event) => onDomain(event.target.value)}
          >
            <option value="">All capability systems</option>
            <optgroup label="Capability systems">
              {selectable.map((system) => (
                <option value={system.id} key={system.id}>
                  {system.shortLabel} ·{" "}
                  {system.visibleCount === 0 && system.id === domain
                    ? `${items.length} assigned, none primary`
                    : `${system.visibleCount} primary${inView}`}
                </option>
              ))}
            </optgroup>
            {unresolved && (
              <optgroup label="No resolved capability">
                <option value={unresolved.id}>
                  Unresolved · {unresolved.visibleCount}{" "}
                  {plural(unresolved.visibleCount, "record", "records")}
                  {inView} · no capability
                </option>
              </optgroup>
            )}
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
          aria-hidden="true"
          style={
            {
              "--planet-color": record
                ? (domainFor(record.classification.primaryDomain)?.color ??
                  "#847f7a")
                : "#b0a39a",
            } as React.CSSProperties
          }
        >
          <span />
          <i />
        </div>
        {/* Keyed by record: another planet's details swap in place rather
            than morphing from the previous planet's. */}
        <div className="galaxy-record-name" key={record?.id || "none"}>
          <span>
            {record
              ? `${record.id} · ${domainFor(record.classification.primaryDomain)?.shortLabel || "Unresolved"}`
              : "No planet selected"}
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
                Record details <ArrowUpRight size={15} aria-hidden="true" />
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
                <ArrowUpRight size={15} aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </div>
        )}
        {/* The one announcement the galaxy makes: which planet is selected. */}
        <p className="sr-only" role="status">
          {record ? `Selected: ${record.name}` : ""}
        </p>
      </div>
      <div className="galaxy-legend">
        <span>
          <i className="galaxy-legend-planet" aria-hidden="true" />1 planet = 1
          catalog record
        </span>
        <span>
          <i className="galaxy-legend-ring" aria-hidden="true" />
          Ring + wireframe = report only
        </span>
        <span>
          <i className="galaxy-legend-link" aria-hidden="true" />
          Dashed arc = secondary capability
        </span>
      </div>
      <p className="galaxy-method-note" id={helpId}>
        Each capability system is drawn as a star system: a sun, with its
        primary records as planets. Records with no resolved capability sit
        apart, with no sun. Position, depth and size are schematic; they do not
        measure scores or similarity. Arrow keys orbit · + / − zoom · Home
        resets.
      </p>
      {fullscreenMessage && (
        <p className="galaxy-method-note" role="status">
          {fullscreenMessage}
        </p>
      )}
    </div>
  );
}
