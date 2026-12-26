import type { CSSProperties } from "react";
import type { Joint, ScaleSpec } from "../../lib/modelCard.types";
import "./evidence.css";

/** Where a value sits on the scale, as a percentage of the track (0–100). */
const at = (scale: ScaleSpec, value: number) => {
  const span = scale.max - scale.min;
  if (!(span > 0) || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, ((value - scale.min) / span) * 100));
};

/**
 * Vertical marks read their x from --at; CSS keeps them inside the track.
 * --p is the same position as a bare number, so a range ghost can work out
 * its distance in pixels from the value dot (--vp) and step clear of it.
 */
const place = (percent: number) =>
  ({ "--at": `${percent}%`, "--p": percent }) as CSSProperties;

/**
 * One value on its scale, with the rest of its cohort as ghosts. The form
 * follows the scale (docs/MODEL_CARDS.md, "Chart form per data shape"):
 * - percent and zero: a bar from 0;
 * - signed: a bar from a drawn zero line, on whichever side the value is;
 * - range (Elo, rating): a dot on the cohort's range line, never a bar,
 *   because the zero is arbitrary;
 * - none (singletons, missing values): nothing at all.
 * The value itself is printed beside the track by the surface, verbatim, so
 * the track is aria-hidden. `ghosts` are the other cohort values (never this
 * one); `joinTop` is the spine's joint with the row above; `trueZero` marks
 * a printed 0 with a tick so it is never mistaken for a missing value.
 * A peer at or near the value stays visible: on a bar its tick stands clear
 * of the bar's edges, and on a range scale its dot steps below the value
 * dot (CSS, in pixels, so the step holds at any track width).
 */
export function ScaleTrack({
  scale,
  value,
  ghosts = [],
  ink = "var(--ember)",
  joinTop,
  selected = false,
  trueZero = false,
  animate = false,
}: {
  scale: ScaleSpec;
  value: number | null;
  ghosts?: number[];
  /** Only for a track that stands back: a value is ember. */
  ink?: string;
  joinTop?: Joint;
  selected?: boolean;
  trueZero?: boolean;
  animate?: boolean;
}) {
  if (scale.kind === "none") return null;
  const range = scale.kind === "range";
  const numeric = value !== null && Number.isFinite(value);
  const peers = ghosts.filter(Number.isFinite);
  // Bars start at zero, or at the scale's edge when zero lies outside it.
  const base = at(scale, Math.min(scale.max, Math.max(scale.min, 0)));
  const end = numeric ? at(scale, value) : base;
  const extent = [...peers, ...(numeric ? [value] : [])];
  return (
    <span
      className="ev-track ev-ink"
      // One measure in one ink (docs/DESIGN.md); the row says whose it is.
      data-series=""
      data-single-series=""
      data-kind={scale.kind}
      data-direction={scale.direction}
      data-selected={selected || undefined}
      data-animate={animate || undefined}
      style={
        {
          "--ev-ink": ink,
          "--vp": numeric && range ? end : undefined,
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <span className="ev-spine" data-join-top={joinTop}>
        {scale.ticks.map((tick) => (
          <i key={tick} style={place(at(scale, tick))} />
        ))}
      </span>
      {scale.kind === "signed" && (
        <span className="ev-zero-line" style={place(base)} />
      )}
      {range && extent.length > 1 && (
        <span
          className="ev-range"
          style={{
            left: `${at(scale, Math.min(...extent))}%`,
            width: `${at(scale, Math.max(...extent)) - at(scale, Math.min(...extent))}%`,
          }}
        />
      )}
      {peers.map((peer, i) => (
        <span key={i} className="ev-ghost" style={place(at(scale, peer))} />
      ))}
      {numeric && !range && end !== base && (
        <span
          className="ev-bar"
          data-sign={end < base ? "negative" : "positive"}
          style={{
            left: `${Math.min(base, end)}%`,
            width: `${Math.abs(end - base)}%`,
          }}
        />
      )}
      {numeric && range && <span className="ev-dot" style={place(end)} />}
      {!range && (trueZero || (numeric && value === 0)) && (
        <span className="ev-zero-tick" style={place(at(scale, 0))} />
      )}
    </span>
  );
}
