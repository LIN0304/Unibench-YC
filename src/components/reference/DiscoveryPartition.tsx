import { useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { Benchmark } from "../../lib/catalog";
import { benchmarks } from "../../lib/catalog";
import { countScale, positionOn } from "../../lib/cohort";
import { PARTS, PART_OWN, PART_REST } from "../../lib/inks";
import { AUTHOR_SOURCE, discoveryPartition } from "../../lib/referenceData";
import { DimensionHead } from "../evidence/DimensionHead";
import "./reference.css";

export const PARTITION_WORDS =
  "catalog records by where they were found · a count, not a ranking";

/** A hub keeps its colour whatever part of the catalog is shown. */
const inkOf = new Map(
  discoveryPartition().map(({ name }, index) => [
    name,
    name === AUTHOR_SOURCE ? PART_OWN : (PARTS[index] ?? PART_REST),
  ]),
);
const ink = (name: string) =>
  ({ "--ink": inkOf.get(name) ?? PART_REST }) as CSSProperties;

/**
 * Where every catalog record was found: one bar of twelve segments, one per
 * hub with records and one for records found through their own author or
 * primary source. The bar sits on a count head whose last tick contains the
 * total (countScale), so its end is a measured count, not the frame. The
 * strip rides the header panel's bottom border (B5); the list under it
 * names the segments in the same order. The eight largest hubs have a colour
 * each, the small ones after them share a grey, and the records with no hub
 * are the light end.
 */
export function DiscoveryPartition({
  items = benchmarks,
  legendId = "discovery-legend",
}: {
  items?: readonly Benchmark[];
  legendId?: string;
}) {
  const segments = discoveryPartition(items);
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  const scale = countScale(total);
  return (
    <figure
      className="discovery-partition"
      aria-label={`${total.toLocaleString("en")} catalog records by where they were found`}
      aria-describedby={legendId}
      data-total={total}
    >
      <DimensionHead
        scale={scale}
        words={PARTITION_WORDS}
        className="discovery-head"
      />
      <div className="discovery-lane" aria-hidden="true">
        <div
          className="discovery-bar"
          style={{ "--share": positionOn(scale, total) } as CSSProperties}
        >
          {segments.map((segment) => (
            <span
              key={segment.name}
              className="discovery-segment"
              data-name={segment.name}
              data-count={segment.count}
              title={`${segment.name}: ${segment.count.toLocaleString("en")}`}
              style={
                {
                  ...ink(segment.name),
                  "--part": segment.count / total,
                } as CSSProperties
              }
            />
          ))}
        </div>
      </div>
    </figure>
  );
}

/**
 * The largest segments named in place, under the strip in the gap below the
 * header: each label starts at its segment's left edge, marked by a
 * boundary line that drops from the strip, and is printed only where its
 * name and count fit inside the segment's width on one line, so labels
 * never overlap each other or run past their segment. The rest are read
 * from the legend, which lists every segment; this row repeats it, so it
 * is aria-hidden.
 */
export function DiscoveryLabels({
  items = benchmarks,
}: {
  items?: readonly Benchmark[];
}) {
  const segments = discoveryPartition(items);
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  const scale = countScale(total);
  const root = useRef<HTMLDivElement>(null);
  const key = segments.map((s) => `${s.name}:${s.count}`).join("|");

  // Measured before paint and again on resize and once fonts load: a label
  // shows only when its one line fits its segment.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const fit = () => {
      node.removeAttribute("data-empty");
      const labels = [
        ...node.querySelectorAll<HTMLElement>(".discovery-label"),
      ];
      for (const label of labels) label.removeAttribute("data-fit");
      let shown = 0;
      for (const label of labels) {
        const text = label.firstElementChild as HTMLElement | null;
        if (!text) continue;
        const room =
          label.clientWidth - parseFloat(getComputedStyle(label).paddingLeft);
        if (text.getBoundingClientRect().width <= room - 4) {
          label.setAttribute("data-fit", "");
          shown++;
        }
      }
      if (!shown) node.setAttribute("data-empty", "");
    };
    fit();
    const observer =
      typeof ResizeObserver === "undefined" || !node.parentElement
        ? null
        : new ResizeObserver(fit);
    if (node.parentElement) observer?.observe(node.parentElement);
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => observer?.disconnect();
  }, [key]);

  return (
    <div
      className="discovery-labels"
      ref={root}
      aria-hidden="true"
      style={{ "--share": positionOn(scale, total) } as CSSProperties}
    >
      <div
        className="discovery-labels-track"
        style={{
          gridTemplateColumns: segments
            .map((segment) => `minmax(0, ${segment.count}fr)`)
            .join(" "),
        }}
      >
        {segments.map((segment) => (
          <span
            key={segment.name}
            className="discovery-label"
            style={ink(segment.name)}
            data-name={segment.name}
            data-count={segment.count}
          >
            <span className="discovery-label-text">
              {segment.name}{" "}
              <span className="discovery-count">
                {segment.count.toLocaleString("en")}
              </span>
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** The partition's segments in words, in the bar's order. */
export function DiscoveryLegend({
  items = benchmarks,
  id = "discovery-legend",
}: {
  items?: readonly Benchmark[];
  id?: string;
}) {
  const segments = discoveryPartition(items);
  return (
    <ol
      className="discovery-legend"
      id={id}
      aria-label="Segments, left to right"
    >
      <li className="discovery-order" aria-hidden="true">
        Left to right
      </li>
      {segments.map((segment) => (
        <li key={segment.name} data-hub={segment.hub || undefined}>
          <i
            className="discovery-swatch"
            style={ink(segment.name)}
            aria-hidden="true"
          />
          <span className="discovery-name">{segment.name}</span>{" "}
          <span className="discovery-count">
            {segment.count.toLocaleString("en")}
          </span>
        </li>
      ))}
    </ol>
  );
}
