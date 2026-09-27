import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  MoveHorizontal,
} from "lucide-react";
import {
  frontierModelById,
  providerColor,
  type ScoreBenchmark,
  type ScoreObservation,
} from "../../lib/modelScores";
import { CompanyMark } from "../CompanyMark";
import { SourceMatrix } from "./SourceMatrix";
import { prefersReducedMotion } from "../../lib/motion";

export function relativeRank(
  value: number,
  values: number[],
  direction: "higher" | "lower",
) {
  if (values.length < 2) return 0.5;
  const worse = values.filter((v) =>
    direction === "higher" ? v < value : v > value,
  ).length;
  const tied = values.filter((v) => v === value).length;
  return (worse + (tied - 1) / 2) / (values.length - 1);
}

interface Props {
  rows: ScoreObservation[];
  metrics: ScoreBenchmark[];
  selected: string;
  selectedMetric: string;
  onSelectModel: (id: string) => void;
  onSelectMetric: (id: string) => void;
  onInspect: (score: ScoreObservation) => void;
}

export function SourceProfiles({
  rows,
  metrics,
  selected,
  selectedMetric,
  onSelectModel,
  onSelectMetric,
  onInspect,
}: Props) {
  const [initialMetric] = useState(selectedMetric);
  const [hovered, setHovered] = useState<string | null>(null);
  const [preview, setPreview] = useState<ScoreObservation | null>(null);
  const weave = useRef<HTMLDivElement>(null);
  const exactValues = useRef<HTMLDivElement>(null);
  const ordered = useMemo(
    () =>
      [...metrics].sort(
        (a, b) =>
          Number(b.id === initialMetric) - Number(a.id === initialMetric),
      ),
    [metrics, initialMetric],
  );
  const pages = Math.max(1, Math.ceil(ordered.length / 6));
  const currentPage = Math.floor(
    Math.max(
      0,
      ordered.findIndex((metric) => metric.id === selectedMetric),
    ) / 6,
  );
  const displayed = ordered.slice(currentPage * 6, currentPage * 6 + 6);
  const models = [...new Set(rows.map((row) => row.modelId))];
  const width = Math.max(660, displayed.length * 132 + 60);
  const x = (i: number) =>
    72 + (i * (width - 144)) / Math.max(1, displayed.length - 1);
  const y = (rank: number) => 234 - rank * 178;
  const validPreview =
    preview && rows.some((row) => row.id === preview.id) ? preview : null;
  const focus = validPreview?.modelId || hovered || selected;
  const values = displayed.map((metric) =>
    rows
      .filter((row) => row.benchmarkId === metric.id && row.value !== null)
      .map((row) => row.value!),
  );
  const lookup = new Map(
    rows.map((row) => [`${row.modelId}:${row.benchmarkId}`, row]),
  );
  const numeric = rows.filter((row) => row.value !== null).length;
  const ranks = useMemo(() => {
    const result = new Map<string, number>();
    for (const metric of metrics) {
      const observations = rows.filter(
        (row) => row.benchmarkId === metric.id && row.value !== null,
      );
      const scores = observations.map((row) => row.value!);
      for (const row of observations)
        result.set(row.id, relativeRank(row.value!, scores, metric.direction));
    }
    return result;
  }, [metrics, rows]);
  const active = validPreview || lookup.get(`${selected}:${selectedMetric}`);
  const activeMetric = metrics.find(
    (metric) => metric.id === (active?.benchmarkId || selectedMetric),
  );
  const activeModel = frontierModelById.get(active?.modelId || selected);
  const selectObservation = (row: ScoreObservation) => {
    onSelectModel(row.modelId);
    onSelectMetric(row.benchmarkId);
  };
  const focusedAxis = x(
    Math.max(
      0,
      displayed.findIndex((metric) => metric.id === selectedMetric),
    ),
  );
  useEffect(() => {
    if (!weave.current) return;
    const reduced = prefersReducedMotion();
    weave.current.scrollTo({
      left: Math.max(0, focusedAxis - weave.current.clientWidth / 2),
      behavior: reduced ? "instant" : "smooth",
    });
    const tableViewport = exactValues.current;
    const column =
      tableViewport &&
      [
        ...tableViewport.querySelectorAll<HTMLElement>("th[data-metric-id]"),
      ].find((node) => node.dataset.metricId === selectedMetric);
    if (tableViewport && column) {
      const labelWidth = tableViewport
        .querySelector("th")!
        .getBoundingClientRect().width;
      const left =
        column.getBoundingClientRect().left -
        tableViewport.getBoundingClientRect().left +
        tableViewport.scrollLeft;
      tableViewport.scrollTo({
        left: Math.max(
          0,
          left -
            labelWidth -
            (tableViewport.clientWidth - labelWidth - column.clientWidth) / 2,
        ),
        behavior: reduced ? "instant" : "smooth",
      });
    }
  }, [focusedAxis, currentPage, selectedMetric]);

  return (
    <div className="source-profiles" data-testid="source-profiles">
      <div className="source-map-heading">
        <h3>
          Report map <span>{rows.length} original cells</span>
        </h3>
        <div aria-label="Source matrix legend">
          <span>
            <i className="map-key-numeric" /> {numeric} numeric
          </span>
          <span>
            <i className="map-key-missing" /> {rows.length - numeric} nonnumeric
          </span>
          <span>
            <i className="map-key-absent" /> No source cell
          </span>
        </div>
      </div>
      <SourceMatrix
        rows={rows}
        metrics={ordered}
        models={models}
        selected={selected}
        selectedMetric={selectedMetric}
        windowIds={new Set(displayed.map((metric) => metric.id))}
        ranks={ranks}
        onSelect={selectObservation}
        onSelectModel={onSelectModel}
        onSelectMetric={onSelectMetric}
        onPreview={setPreview}
      />
      <div className="source-map-caption">
        <span>
          Brighter = better rank within one evaluation. Hollow = nonnumeric.
        </span>
        <span>Tap a cell to focus · arrows to navigate</span>
      </div>
      <div className="profile-focus-rail">
        <div className="profile-focus-controls">
          <label>
            <span>Follow model</span>
            <select
              aria-label="Profile model"
              value={models.includes(selected) ? selected : ""}
              onChange={(event) => onSelectModel(event.target.value)}
            >
              {!models.includes(selected) && (
                <option value="" disabled>
                  Choose a model
                </option>
              )}
              {models.map((id) => (
                <option key={id} value={id}>
                  {frontierModelById.get(id)?.name || id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Focus evaluation</span>
            <select
              aria-label="Score evaluation"
              value={selectedMetric}
              onChange={(event) => onSelectMetric(event.target.value)}
            >
              {ordered.map((metric, index) => (
                <option key={metric.id} value={metric.id}>
                  {String(index + 1).padStart(2, "0")} · {metric.name}
                </option>
              ))}
            </select>
          </label>
          <div className="profile-window-controls">
            <span>
              Axes {currentPage * 6 + 1}–
              {Math.min((currentPage + 1) * 6, ordered.length)}{" "}
              <small>/ {ordered.length}</small>
            </span>
            <button
              aria-label="Previous profile evaluations"
              disabled={currentPage === 0}
              onClick={() => onSelectMetric(ordered[(currentPage - 1) * 6].id)}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              aria-label="Next profile evaluations"
              disabled={currentPage >= pages - 1}
              onClick={() => onSelectMetric(ordered[(currentPage + 1) * 6].id)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
        <div
          className="profile-readout"
          aria-live="polite"
          aria-atomic="true"
          data-testid="profile-readout"
        >
          <CompanyMark
            provider={activeModel?.provider || "Unknown"}
            size={21}
          />
          <div>
            <span>{activeModel?.name || "Choose a model"}</span>
            <span>
              {activeMetric?.name || "Choose an evaluation"}{" "}
              <small>
                {activeMetric?.unit} ·{" "}
                {activeMetric?.direction === "lower" ? "lower" : "higher"} is
                better
              </small>
            </span>
          </div>
          <button
            disabled={!active}
            onClick={() => active && onInspect(active)}
            aria-label={
              active
                ? `Inspect focused source value: ${active.displayValue}`
                : "No source cell for this selection"
            }
          >
            <strong>{active ? active.displayValue : "No source cell"}</strong>
            <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
      <div
        className="profile-scroll"
        ref={weave}
        tabIndex={0}
        role="region"
        aria-label="Scrollable source capability weave"
      >
        <svg
          width={width}
          height="306"
          role="group"
          aria-label="Within-report relative ranks across evaluations. Higher positions mean better rank; exact values are available in the table below."
        >
          <defs>
            <pattern
              id="profile-field"
              width="18"
              height="18"
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx="1"
                cy="1"
                r="0.55"
                fill="currentColor"
                opacity=".12"
              />
            </pattern>
          </defs>
          <rect width={width} height="270" fill="url(#profile-field)" />
          {[0, 0.5, 1].map((rank) => (
            <line
              key={rank}
              x1="24"
              x2={width - 24}
              y1={y(rank)}
              y2={y(rank)}
              className="profile-horizontal"
            />
          ))}
          <text x="24" y="24" className="profile-scale">
            BEST REPORTED RANK
          </text>
          <rect
            x="-16"
            y="44"
            width="32"
            height="202"
            className="profile-focus-axis"
            rx="3"
            style={{
              transform: `translateX(${focusedAxis}px)`,
            }}
          />
          {displayed.map((metric, i) => (
            <g key={metric.id}>
              <line
                x1={x(i)}
                x2={x(i)}
                y1="44"
                y2="246"
                className="profile-axis"
              />
              <text
                x={x(i)}
                y="270"
                textAnchor="middle"
                className="profile-axis-label"
              >
                <title>{metric.name}</title>
                {metric.name.length > 18
                  ? metric.name.slice(0, 17) + "…"
                  : metric.name}
              </text>
              <text
                x={x(i)}
                y="292"
                textAnchor="middle"
                className="profile-axis-unit"
              >
                {metric.direction === "lower" ? "↓" : "↑"} {metric.unit} · n=
                {values[i].length}
              </text>
            </g>
          ))}
          {models.map((id, modelIndex) => {
            const model = frontierModelById.get(id);
            const points = displayed.map((metric, index) => {
              const row = lookup.get(`${id}:${metric.id}`);
              return row?.value !== null && row?.value !== undefined
                ? {
                    x: x(index),
                    y: y(
                      relativeRank(row.value, values[index], metric.direction),
                    ),
                    row,
                  }
                : null;
            });
            const segments: string[] = [];
            points.forEach((point, i) => {
              const next = points[i + 1];
              if (point && next) {
                const middle = (point.x + next.x) / 2;
                segments.push(
                  `M ${point.x} ${point.y} C ${middle} ${point.y}, ${middle} ${next.y}, ${next.x} ${next.y}`,
                );
              }
            });
            return (
              <g
                key={id}
                className={`profile-model ${id === focus ? "focused" : ""}`}
                style={
                  {
                    "--profile-color": providerColor(model?.provider || ""),
                    // Capped, so a long cohort still finishes drawing promptly.
                    "--profile-delay": `${Math.min(modelIndex, 10) * 30}ms`,
                  } as React.CSSProperties
                }
                onMouseEnter={() => setHovered(id)}
                onMouseLeave={() => setHovered(null)}
              >
                <path
                  key={`${id}:${currentPage}`}
                  d={segments.join(" ")}
                  className="profile-thread"
                  pathLength="1"
                />
                {points.map((point, i) =>
                  point ? (
                    <circle
                      key={point.row.id}
                      cx={point.x}
                      cy={point.y}
                      r={id === focus ? 5 : 3.4}
                      className="profile-point"
                      tabIndex={0}
                      role="button"
                      aria-label={`${model?.name}, ${displayed[i].name}: ${point.row.displayValue}; inspect evidence`}
                      onClick={() => {
                        selectObservation(point.row);
                        onInspect(point.row);
                      }}
                      onMouseEnter={() => setPreview(point.row)}
                      onMouseLeave={() => setPreview(null)}
                      onFocus={() => {
                        setHovered(id);
                        setPreview(point.row);
                      }}
                      onBlur={() => {
                        setHovered(null);
                        setPreview(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          selectObservation(point.row);
                          onInspect(point.row);
                        }
                      }}
                    >
                      <title>
                        {model?.name} · {displayed[i].name}:{" "}
                        {point.row.displayValue}
                      </title>
                    </circle>
                  ) : null,
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="profile-caption">
        <span>
          <MoveHorizontal size={14} /> Relative rank per axis · ties share a
          position · gaps mean missing data
        </span>
        <span>Not a time series or a universal capability score</span>
      </div>
      <div className="profile-matrix-title">
        <span className="model-eyebrow">EXACT SOURCE VALUES</span>
        <span>Original labels · select a value for evidence</span>
      </div>
      <div
        className="profile-matrix-scroll"
        ref={exactValues}
        tabIndex={0}
        role="region"
        aria-label="Exact values for capability profiles"
      >
        <table
          className="profile-matrix"
          style={
            { "--profile-columns": displayed.length } as React.CSSProperties
          }
        >
          <thead>
            <tr>
              <th scope="col">Model / configuration</th>
              {displayed.map((metric) => (
                <th
                  scope="col"
                  key={metric.id}
                  data-metric-id={metric.id}
                  className={metric.id === selectedMetric ? "focused" : ""}
                >
                  {metric.name}
                  <small>
                    {metric.unit} ·{" "}
                    {metric.direction === "lower" ? "lower" : "higher"} is
                    better
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {models.map((id) => (
              <tr key={id} className={id === selected ? "selected" : ""}>
                <th scope="row">{frontierModelById.get(id)?.name}</th>
                {displayed.map((metric) => {
                  const row = lookup.get(`${id}:${metric.id}`);
                  return (
                    <td
                      key={metric.id}
                      className={metric.id === selectedMetric ? "focused" : ""}
                    >
                      {row ? (
                        <button
                          onClick={() => {
                            selectObservation(row);
                            onInspect(row);
                          }}
                          className={row.value === null ? "missing" : ""}
                          aria-label={`${frontierModelById.get(id)?.name}, ${metric.name}: ${row.displayValue}; inspect source`}
                        >
                          {row.displayValue}
                        </button>
                      ) : (
                        <span className="missing">No source cell</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
