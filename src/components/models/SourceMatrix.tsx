import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  frontierModelById,
  type ScoreBenchmark,
  type ScoreObservation,
} from "../../lib/modelScores";
import { CompanyMark } from "../CompanyMark";
import { prefersReducedMotion } from "../../lib/motion";

interface Props {
  rows: ScoreObservation[];
  metrics: ScoreBenchmark[];
  models: string[];
  selected: string;
  selectedMetric: string;
  windowIds: Set<string>;
  ranks: Map<string, number>;
  onSelect: (row: ScoreObservation) => void;
  onSelectModel: (id: string) => void;
  onSelectMetric: (id: string) => void;
  onPreview: (row: ScoreObservation | null) => void;
}

/** One interactive cell per original observation; unreported combinations are holes. */
export function SourceMatrix({
  rows,
  metrics,
  models,
  selected,
  selectedMetric,
  windowIds,
  ranks,
  onSelect,
  onSelectModel,
  onSelectMetric,
  onPreview,
}: Props) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const scroll = useRef<HTMLDivElement>(null);
  const lookup = new Map(
    rows.map((row) => [`${row.modelId}:${row.benchmarkId}`, row]),
  );
  const active =
    lookup.get(`${selected}:${selectedMetric}`) ||
    rows.find((row) => row.benchmarkId === selectedMetric) ||
    rows[0];
  useEffect(() => {
    const viewport = scroll.current;
    const target = active && buttons.current.get(active.id);
    if (!viewport || !target) return;
    const labelWidth =
      viewport.querySelector(".source-map-label")?.getBoundingClientRect()
        .width || 0;
    const targetLeft =
      target.getBoundingClientRect().left -
      viewport.getBoundingClientRect().left +
      viewport.scrollLeft;
    viewport.scrollTo({
      left: Math.max(
        0,
        targetLeft - labelWidth - (viewport.clientWidth - labelWidth) / 2,
      ),
      behavior: prefersReducedMotion() ? "instant" : "smooth",
    });
  }, [active?.id]);

  function move(
    event: KeyboardEvent<HTMLButtonElement>,
    modelIndex: number,
    metricIndex: number,
  ) {
    let row = modelIndex;
    let column = metricIndex;
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    if (!horizontal && !vertical && event.key !== "Home" && event.key !== "End")
      return;
    event.preventDefault();
    if (event.key === "Home" || event.key === "End") {
      if (event.ctrlKey || event.metaKey)
        row = event.key === "Home" ? 0 : models.length - 1;
      column = event.key === "Home" ? -1 : metrics.length;
    }
    const delta =
      event.key === "ArrowLeft" ||
      event.key === "ArrowUp" ||
      event.key === "End"
        ? -1
        : 1;
    while (true) {
      if (vertical) row += delta;
      else column += delta;
      if (
        row < 0 ||
        row >= models.length ||
        column < 0 ||
        column >= metrics.length
      )
        break;
      const next = lookup.get(`${models[row]}:${metrics[column].id}`);
      if (next) {
        buttons.current.get(next.id)?.focus({ preventScroll: true });
        buttons.current.get(next.id)?.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: "instant",
        });
        break;
      }
    }
  }

  return (
    <div
      className="source-map-scroll"
      ref={scroll}
      role="region"
      aria-label="Full report score matrix"
    >
      <div
        className="source-map"
        role="grid"
        aria-label="Every original source cell. Arrow keys move between reported cells; Enter selects a model and evaluation."
        aria-rowcount={models.length + 1}
        aria-colcount={metrics.length + 1}
        style={{ "--metric-count": metrics.length } as CSSProperties}
        onMouseLeave={() => onPreview(null)}
      >
        <div
          className="source-map-row source-map-head"
          role="row"
          aria-rowindex={1}
        >
          <span role="columnheader" className="source-map-label">
            MODEL / EVALUATION
          </span>
          {metrics.map((metric, index) => (
            <div
              role="columnheader"
              key={metric.id}
              aria-label={`${index + 1}. ${metric.name}`}
              className={windowIds.has(metric.id) ? "in-window" : ""}
            >
              <button
                tabIndex={-1}
                onClick={() => onSelectMetric(metric.id)}
                aria-label={`Focus evaluation ${metric.name}`}
                aria-pressed={selectedMetric === metric.id}
                title={`${index + 1}. ${metric.name} · ${metric.unit}`}
              >
                {index === 0 ||
                (index + 1) % 5 === 0 ||
                selectedMetric === metric.id ? (
                  String(index + 1).padStart(2, "0")
                ) : (
                  <i className="source-map-tick" aria-hidden="true" />
                )}
              </button>
            </div>
          ))}
        </div>
        {models.map((id, rowIndex) => {
          const model = frontierModelById.get(id);
          return (
            <div
              className={`source-map-row ${selected === id ? "selected" : ""}`}
              role="row"
              aria-rowindex={rowIndex + 2}
              key={id}
            >
              <div role="rowheader" className="source-map-label">
                <button
                  onClick={() => onSelectModel(id)}
                  aria-pressed={selected === id}
                  title={model?.name}
                >
                  <CompanyMark
                    provider={model?.provider || "Unknown"}
                    size={16}
                  />
                  <span>{model?.name || id}</span>
                </button>
              </div>
              {metrics.map((metric, columnIndex) => {
                const observation = lookup.get(`${id}:${metric.id}`);
                const inWindow = windowIds.has(metric.id);
                return observation ? (
                  <button
                    key={metric.id}
                    ref={(node) => {
                      if (node) buttons.current.set(observation.id, node);
                      else buttons.current.delete(observation.id);
                    }}
                    role="gridcell"
                    data-observation-id={observation.id}
                    data-metric-id={metric.id}
                    data-model-id={id}
                    data-numeric={observation.value !== null}
                    className={`source-map-cell ${inWindow ? "in-window" : ""} ${observation.value === null ? "nonnumeric" : "numeric"}`}
                    style={
                      {
                        "--cell-level":
                          0.18 + (ranks.get(observation.id) ?? 0.5) * 0.82,
                      } as CSSProperties
                    }
                    tabIndex={active?.id === observation.id ? 0 : -1}
                    aria-selected={
                      selected === id && selectedMetric === metric.id
                    }
                    aria-label={`${model?.name || id}, ${metric.name}: ${observation.displayValue}; focus evaluation`}
                    title={`${model?.name || id} · ${metric.name}: ${observation.displayValue}`}
                    onMouseEnter={() => onPreview(observation)}
                    onFocus={() => {
                      onPreview(observation);
                      onSelect(observation);
                    }}
                    onBlur={() => onPreview(null)}
                    onClick={() => onSelect(observation)}
                    onKeyDown={(event) => move(event, rowIndex, columnIndex)}
                  >
                    <i aria-hidden="true" />
                  </button>
                ) : (
                  <span
                    key={metric.id}
                    role="gridcell"
                    className={`source-map-cell absent ${inWindow ? "in-window" : ""}`}
                    aria-label={`${model?.name || id}, ${metric.name}: No source cell`}
                    title="No source cell"
                  >
                    <i aria-hidden="true" />
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
