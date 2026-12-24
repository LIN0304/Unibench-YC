import type { CSSProperties } from "react";
import { TriangleAlert } from "lucide-react";
import { DimensionHead } from "../evidence/DimensionHead";
import { countScale } from "../../lib/cohort";
import { countWords, sourceHealth } from "../../lib/liveSources";
import type { LiveStatus, SourceStatus } from "../../lib/liveSources";

/** Each current state in words; "changed" is the last check's result. */
export const STATE_WORDS: Record<SourceStatus, string> = {
  pending: "Not fetched yet",
  checking: "Checking now",
  unchanged: "Unchanged on the last check",
  changed: "Changed on the last check",
  error: "Failed on the last check",
};

/**
 * "as of 14:03:22 · service unreachable": a figure the service last
 * reported, marked in text ink with a muted warning glyph. It never moves
 * and never uses the warning colour, which sits next to amber.
 */
export function AsOf({
  time,
  className,
  id,
}: {
  time: string;
  className?: string;
  id?: string;
}) {
  return (
    <span
      className={["live-asof", className].filter(Boolean).join(" ")}
      id={id}
    >
      <TriangleAlert size={12} aria-hidden="true" />
      {time ? `as of ${time}` : "as of the last answer"} · service unreachable
    </span>
  );
}

/**
 * Where the pixel of ground between two neighbouring segments is taken:
 * from the larger of the two, so a state of one or two sources out of
 * hundreds (a segment a pixel or so wide) keeps its whole length instead of
 * losing it to the gap. A failure has its own outline and needs no gap.
 */
function groundGaps(present: { status: SourceStatus; count: number }[]) {
  const sides = new Map<SourceStatus, string[]>();
  const take = (status: SourceStatus, side: "start" | "end") =>
    sides.set(status, [...(sides.get(status) ?? []), side]);
  for (let i = 1; i < present.length; i++) {
    const before = present[i - 1];
    const after = present[i];
    if (before.status === "error" || after.status === "error") continue;
    if (before.count >= after.count) take(before.status, "end");
    else take(after.status, "start");
  }
  return new Map([...sides].map(([status, list]) => [status, list.join(" ")]));
}

/**
 * Source health: every registered source in exactly one current state, as
 * the service counts them under one lock (a refresh in flight included:
 * its sources are "checking now"). The strip is a count on a count head
 * (countScale), so its length is the source total and each segment is its
 * share; the list below says the same in words. The ever-changed counter
 * ("changed since baseline") is a different fact and is never drawn here.
 */
export function SourceHealth({
  counts,
  connection,
}: {
  counts: LiveStatus["counts"] | undefined;
  connection: "online" | "lost" | "unknown";
}) {
  // States change by the second while a fetch runs, so a lost service's
  // last partition is not shown as if it were current: without a service,
  // the states are unknown.
  const health = connection === "online" ? sourceHealth(counts) : null;
  let body;
  if (connection !== "online")
    body = (
      <p className="source-health-note">
        <TriangleAlert size={12} aria-hidden="true" />
        Source states unknown · service unreachable
      </p>
    );
  else if (!health)
    body = (
      <p className="source-health-note">
        This service does not report a partition of source states. Nothing is
        inferred from its other counters.
      </p>
    );
  else {
    const scale = countScale(health.total);
    const present = health.parts.filter((part) => part.count > 0);
    const gaps = groundGaps(present);
    body = (
      <>
        <div className="source-health-figure">
          <DimensionHead
            scale={scale}
            words="sources · a count, not a ranking"
          />
          <div className="source-health-strip" aria-hidden="true">
            {health.parts.map(({ status, count }) => (
              <span
                key={status}
                className="source-health-segment"
                data-status={status}
                data-count={count}
                data-gap={gaps.get(status)}
                style={{ "--share": count / scale.max } as CSSProperties}
              />
            ))}
          </div>
        </div>
        <ul className="source-health-legend">
          {present.map(({ status, count }) => (
            <li key={status} data-status={status}>
              <span className="source-health-swatch" aria-hidden="true" />
              <span>
                {STATE_WORDS[status]} · <strong>{countWords(count)}</strong>
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <section
      className="source-health"
      aria-labelledby="source-health-title"
      data-connection={connection}
    >
      <div className="source-health-heading">
        <h2 id="source-health-title">Source states now</h2>
        <p>
          {health
            ? `${countWords(health.total)} registered ${health.total === 1 ? "source" : "sources"}, each in exactly one current state`
            : "Each registered source in exactly one current state"}
        </p>
      </div>
      {body}
    </section>
  );
}
