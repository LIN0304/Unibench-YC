import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/**
 * One model, drawn as one thread through every column it has a number in.
 * It joins rows of the same model, never values: each test keeps its own
 * scale. Drawn only while the columns stand side by side.
 */
export function FollowLine({
  root,
  modelId,
  layout,
}: {
  root: RefObject<HTMLTableRowElement | null>;
  modelId: string | null;
  /** Changes whenever the rows do. */
  layout: string;
}) {
  const [threads, setThreads] = useState<string[]>([]);
  const frame = useRef(0);

  useLayoutEffect(() => {
    const row = root.current;
    if (!row || !modelId) {
      setThreads([]);
      return;
    }
    const measure = () => {
      const box = row.getBoundingClientRect();
      const stops = [
        ...row.querySelectorAll<HTMLElement>(
          `[data-model="${CSS.escape(modelId)}"]`,
        ),
      ].map((el) => el.getBoundingClientRect());
      setThreads(
        stops.slice(1).flatMap((to, i) => {
          const from = stops[i];
          if (to.left <= from.right) return [];
          const x1 = from.right - box.left;
          const y1 = from.top + 13 - box.top;
          const x2 = to.left - box.left;
          const y2 = to.top + 13 - box.top;
          const bend = Math.min(48, (x2 - x1) / 2);
          return [
            `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`,
          ];
        }),
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(measure);
    });
    observer.observe(row);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [root, modelId, layout]);

  if (!threads.length) return null;
  return (
    <svg className="cx-thread" aria-hidden="true">
      {threads.map((d) => (
        <path key={d} d={d} pathLength={1} />
      ))}
    </svg>
  );
}
