import { useEffect, useRef } from "react";
import type { ScoreDataset, ScoreObservation } from "../../lib/modelScores";

export function EvidenceField({
  rows,
  name,
  dataset,
  motion,
}: {
  rows: ScoreObservation[];
  name: string;
  dataset: ScoreDataset;
  motion: boolean;
}) {
  const field = useRef<HTMLDivElement>(null);
  const sample = rows.slice(0, 64);
  const numeric = rows.filter((row) => row.value !== null).length;
  const missing = rows.length - numeric;
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => (element.dataset.visible = String(entry.isIntersecting)),
      { threshold: 0.1 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      className="fl-evidence-field"
      ref={field}
      data-motion={motion}
      data-visible="false"
    >
      <div className="fl-field-label">
        <span>OBSERVATION REACTOR</span>
        <span>{String(rows.length).padStart(3, "0")} OBSERVATIONS</span>
      </div>
      <svg className="fl-reactor" viewBox="0 0 400 310" aria-hidden="true">
        <defs>
          <pattern
            id="frontier-field-grid"
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 24 0 H 0 V 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.4"
            />
          </pattern>
        </defs>
        <rect
          width="400"
          height="310"
          fill="url(#frontier-field-grid)"
          className="fl-field-grid"
        />
        <g className="fl-reactor-frame">
          <ellipse cx="200" cy="154" rx="162" ry="101" />
          <ellipse cx="200" cy="154" rx="121" ry="137" />
          <path d="M 200 10 V 298 M 30 154 H 370" />
        </g>
        <g className="fl-reactor-orbit">
          <circle cx="200" cy="154" r="86" />
          <path d="M 200 37 L 309 116 L 267 245 L 133 245 L 91 116 Z" />
        </g>
        {sample.map((row, index) => {
          const angle =
            (index * Math.PI * 2) / Math.max(1, sample.length) - Math.PI / 2;
          const radius = 102 + (index % 3) * 21;
          const x = 200 + Math.cos(angle) * radius;
          const y = 154 + Math.sin(angle) * radius * 0.78;
          return (
            <g
              key={row.id}
              className={
                row.value === null ? "fl-field-missing" : "fl-field-numeric"
              }
            >
              <path d={`M 200 154 L ${x} ${y}`} className="fl-cell-link" />
              <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
                {row.value === null ? "?" : "+"}
              </text>
            </g>
          );
        })}
        <rect
          x="153"
          y="125"
          width="94"
          height="59"
          rx="2"
          className="fl-reactor-core"
        />
        <text x="200" y="144" textAnchor="middle" className="fl-core-label">
          RETAINED
        </text>
        <text x="200" y="170" textAnchor="middle" className="fl-core-number">
          {rows.length}
        </text>
      </svg>
      <div className="fl-field-legend">
        <span>
          <b>+</b> {numeric} numeric
        </span>
        <span>
          <b>?</b> {missing} nonnumeric
        </span>
      </div>
      <div className="fl-signal-text" aria-hidden="true">
        {sample.slice(0, 4).map((row) => (
          <div key={row.id}>
            <span>{row.value === null ? "?" : "+"}</span>
            <span>
              {dataset.benchmarks.find(
                (metric) => metric.id === row.benchmarkId,
              )?.name || row.benchmarkId}
            </span>
            <b>{row.displayValue}</b>
          </div>
        ))}
      </div>
      <p className="fl-field-caption">
        {name} · {sample.length} displayed glyphs from {rows.length} retained
        observations. Position is schematic; each + or ? represents one
        observation backed by a source value.
      </p>
    </div>
  );
}
