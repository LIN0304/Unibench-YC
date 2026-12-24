import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import {
  dateNumber,
  dateString,
  scoreObservations,
  scoreSources,
  timelineMax,
  timelineMin,
} from "../../lib/modelScores";
// Styles: timeline.css, which dashboard.tsx loads in cascade order.

const longDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const shortDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const format = (day: number) => longDate.format(new Date(day * 86400000));

interface Props {
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
}
export function Timeline({ start, end, onChange }: Props) {
  const titleId = useId();
  const hintId = useId();
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const current = useRef({ start, end, onChange });
  current.current = { start, end, onChange };
  const length = Math.max(1, timelineMax - timelineMin);
  const percent = (n: number) => ((n - timelineMin) / length) * 100;
  const density = useMemo(() => {
    const counts = Array.from({ length: 72 }, () => 0);
    for (const score of scoreObservations) {
      if (score.value === null || !score.date) continue;
      const day = dateNumber(score.date);
      const index = Math.min(
        71,
        Math.floor(((day - timelineMin) / length) * 72),
      );
      if (index >= 0 && index < 72) counts[index]++;
    }
    return counts;
  }, [length]);
  const events = [
    ...new Set(
      scoreSources
        .map((s) => s.publishedAt)
        .filter((d): d is string => Boolean(d)),
    ),
  ].sort();
  const peakDensity = Math.max(1, ...density);
  useEffect(() => {
    if (!playing) return;
    let visible = true;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    if (ref.current) io.observe(ref.current);
    const timer = setInterval(() => {
      if (!visible || document.hidden) return;
      const c = current.current;
      const next = Math.min(timelineMax, c.end + 1);
      c.onChange(c.start, next);
      if (next === timelineMax) setPlaying(false);
    }, 110);
    return () => {
      clearInterval(timer);
      io.disconnect();
    };
  }, [playing]);
  const stopAndChange = (a: number, b: number) => {
    setPlaying(false);
    onChange(a, b);
  };
  return (
    <section
      className={`timeline-v2${playing ? " is-playing" : ""}`}
      ref={ref}
      aria-label="Score publication timeline"
    >
      <div className="timeline-v2-header">
        <div className="timeline-v2-heading">
          <Activity size={17} aria-hidden="true" />
          <h2 id={titleId}>Publication timeline</h2>
          <span className="timeline-v2-day-count">{end - start + 1} days</span>
        </div>
        <div className="timeline-v2-dates">
          <label>
            <span>From</span>
            <input
              type="date"
              aria-label="Publication window start date"
              min={dateString(timelineMin)}
              max={dateString(end)}
              value={dateString(start)}
              onChange={(e) => {
                const n = dateNumber(e.target.value);
                if (Number.isFinite(n))
                  stopAndChange(Math.max(timelineMin, Math.min(n, end)), end);
              }}
            />
          </label>
          <span className="timeline-v2-date-arrow" aria-hidden="true">
            →
          </span>
          <label>
            <span>Through</span>
            <input
              type="date"
              aria-label="Publication window end date"
              min={dateString(start)}
              max={dateString(timelineMax)}
              value={dateString(end)}
              onChange={(e) => {
                const n = dateNumber(e.target.value);
                if (Number.isFinite(n))
                  stopAndChange(
                    start,
                    Math.min(timelineMax, Math.max(n, start)),
                  );
              }}
            />
          </label>
        </div>
        <div className="timeline-v2-presets">
          <button
            aria-pressed={start === timelineMin && end === timelineMax}
            onClick={() => stopAndChange(timelineMin, timelineMax)}
          >
            All history
          </button>
          <button
            aria-pressed={
              start === Math.max(timelineMin, timelineMax - 29) &&
              end === timelineMax
            }
            onClick={() =>
              stopAndChange(
                Math.max(timelineMin, timelineMax - 29),
                timelineMax,
              )
            }
          >
            Last 30 days
          </button>
          <button
            className="timeline-v2-reset"
            aria-label="Reset publication timeline"
            onClick={() => stopAndChange(timelineMin, timelineMax)}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="timeline-v2-rail" aria-labelledby={titleId}>
        <div className="timeline-v2-density" aria-hidden="true">
          {Array.from({ length: 72 }, (_, i) => {
            const a = timelineMin + (i / 72) * length,
              b = timelineMin + ((i + 1) / 72) * length;
            const count = density[i];
            return (
              <span
                key={i}
                className={a <= end && b >= start ? "in-range" : ""}
                style={{
                  height: count ? `${(count / peakDensity) * 100}%` : "0%",
                }}
              />
            );
          })}
        </div>
        <div
          className="timeline-v2-selection"
          aria-hidden="true"
          style={{
            left: `${percent(start)}%`,
            width: `${percent(end) - percent(start)}%`,
          }}
        />
        <div
          className="timeline-v2-cursor"
          style={{ left: `${percent(end)}%` }}
          aria-hidden="true"
        />
        <input
          className="timeline-v2-slider start"
          type="range"
          min={timelineMin}
          max={timelineMax}
          step={1}
          value={start}
          aria-label="Timeline start"
          aria-describedby={hintId}
          aria-valuetext={format(start)}
          onChange={(e) =>
            stopAndChange(Math.min(Number(e.target.value), end), end)
          }
        />
        <input
          className="timeline-v2-slider end"
          style={{ zIndex: start === end && end < timelineMax ? 5 : 3 }}
          type="range"
          min={timelineMin}
          max={timelineMax}
          step={1}
          value={end}
          aria-label="Timeline end"
          aria-describedby={hintId}
          aria-valuetext={format(end)}
          onChange={(e) =>
            stopAndChange(start, Math.max(Number(e.target.value), start))
          }
        />
      </div>
      <div className="timeline-v2-axis">
        <span>{shortDate.format(new Date(timelineMin * 86400000))}</span>
        <span id={hintId}>
          Drag either handle · source publication dates · inclusive window
        </span>
        <span>{shortDate.format(new Date(timelineMax * 86400000))}</span>
      </div>
      <p className="timeline-density-caption">
        Bar height = numeric score cells per time bin · peak {peakDensity} cells
        · report dates, not model release dates
      </p>
      <div className="timeline-v2-footer">
        <div className="timeline-v2-transport">
          <button
            className="timeline-v2-play"
            aria-label={
              playing
                ? "Pause timeline playback"
                : end === timelineMax
                  ? "Replay timeline"
                  : "Play timeline"
            }
            onClick={() => {
              if (!playing && end === timelineMax) onChange(start, start);
              setPlaying(!playing);
            }}
          >
            {playing ? (
              <Pause size={15} aria-hidden="true" />
            ) : (
              <Play size={15} fill="currentColor" aria-hidden="true" />
            )}
            <span>
              {playing ? "Pause" : end === timelineMax ? "Replay" : "Play"}
            </span>
          </button>
          <button
            className="timeline-v2-step"
            aria-label="Previous publication day"
            disabled={end <= start}
            onClick={() => stopAndChange(start, Math.max(start, end - 1))}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            className="timeline-v2-step"
            aria-label="Next publication day"
            disabled={end >= timelineMax}
            onClick={() => stopAndChange(start, Math.min(timelineMax, end + 1))}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
        <span className="timeline-v2-event-label">Report dates</span>
        <div
          className="timeline-v2-events"
          aria-label="Jump to a source publication"
        >
          {events.map((date) => (
            <button
              key={date}
              className={dateNumber(date) === end ? "active" : ""}
              aria-pressed={dateNumber(date) === end}
              onClick={() =>
                stopAndChange(
                  Math.min(start, dateNumber(date)),
                  dateNumber(date),
                )
              }
              title={scoreSources
                .filter((s) => s.publishedAt === date)
                .map((s) => s.name)
                .join(" · ")}
            >
              <span className="timeline-v2-event-dot" aria-hidden="true" />
              {shortDate.format(new Date(date + "T00:00:00Z"))}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
