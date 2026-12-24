import { useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { flushSync } from "react-dom";
import type { ScaleSpec } from "../../lib/modelCard.types";
import { runClock, STEP_TICKS } from "../../lib/taskPlan";
import type { AttemptSpan, StepRun, TaskPlan } from "../../lib/taskPlan";
import { DimensionHead } from "../evidence/DimensionHead";
import { shortStepTitle } from "./missionLayout";

/** The whole plan at rest takes 18 ticks: six waves of three. */
const PLAN_TICKS = 18;
/** The axis extends in whole waves, so it restages rarely. */
const WAVE = 6;
/** Room after the clock for an attempt's or a wait's label, in px. */
const LABEL_ROOM = 76;

/* The cursor keeps CLEAR px from every mark and label along the axis.
   Where one sits at the current tick, the cursor breaks around the band
   marks occupy in every lane (its centre ±6px, monitor.css) and keeps only
   its stubs above and below. */
const CLEAR = 2;
/** Widths of the printed labels, generous for 12px Inter. */
const ATTEMPT_LABEL = 62;
const WAIT_LABEL = 48;

/** An attempt's outcome, or a wait's, in the tense of the record: a wait
 *  that is still open is waiting; one the retry released waited. */
function outcomeWords(span: AttemptSpan) {
  switch (span.outcome) {
    case "running":
      return "Running";
    case "succeeded":
      return "Complete";
    case "failed":
      return "Failed";
    case "blocked":
      return span.endTick === null
        ? "Waiting on a failed step"
        : "Waited on a failed step until the retry";
  }
}

/** The ticks a span covers, in one cell: "0 to 3", "3", or "From 4" while
 *  it is still open (its outcome says running or waiting). One column, not
 *  a Started and an Ended, so the log wraps inside a phone's width. */
function tickWords(span: AttemptSpan) {
  if (span.endTick === null) return `From ${span.startTick}`;
  if (span.endTick === span.startTick) return `${span.startTick}`;
  return `${span.startTick} to ${span.endTick}`;
}

/**
 * The run ledger: simulated time as one continuous structure under the map.
 * One 22px lane per step and one bar per attempt on a tick axis. A failed
 * attempt keeps its bar (in the negative ink, its slash after its end)
 * beside its retry; a completed one ends in a check. A wait behind a failed
 * step opens with a bracket at the tick it began and runs only as far as
 * simulated time has: the simulation stands still while a failure stands,
 * so an open wait is the bracket and the word "waiting", never a span into
 * ticks that have not happened. The current tick is a 1px amber cursor, the
 * current place, broken wherever a mark or label sits on it so it never
 * covers one. Bars only move while the simulation advances, one tick unit
 * per 900ms tick, linearly; the axis is printed below as a dimension line
 * whose rule runs on to the panel's right edge. The lanes read as table
 * rows (a step column and a tick column on row rules), and the attempt log
 * under them is the same record as a real table, always rendered.
 */
export function RunLedger({
  plan,
  run,
  advancing,
}: {
  plan: TaskPlan;
  run: StepRun[];
  advancing: boolean;
}) {
  const titleId = useId();
  const logId = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState(0);
  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return;
    // A hidden view measures 0: keep the last real width. A real width is
    // applied before the frame is painted, so a view shown for the first
    // time never draws one frame on a guessed scale.
    const first = el.getBoundingClientRect().width;
    if (first > 0) setPlotWidth(Math.round(first));
    const observer = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      if (w > 0) flushSync(() => setPlotWidth(Math.round(w)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const started = run.some((s) => s.history.length > 0);
  const clock = runClock(run);
  // Keep room after the clock for a label, then round up to a whole wave:
  // the scale never moves while a wave is in progress.
  const reserve = plotWidth
    ? Math.ceil((LABEL_ROOM / plotWidth) * PLAN_TICKS * 1.2)
    : STEP_TICKS;
  const end = Math.max(PLAN_TICKS, Math.ceil((clock + reserve) / WAVE) * WAVE);
  const ticks = Array.from(
    { length: end / STEP_TICKS + 1 },
    (_, i) => i * STEP_TICKS,
  );
  const scale: ScaleSpec = {
    kind: "zero",
    min: 0,
    max: end,
    ticks,
    unit: "ticks",
    direction: "higher",
    key: `ticks:0:${end}`,
    caption: "",
  };
  const at = (tick: number) => (tick / end) * 100;
  const px = (tick: number) => (tick / end) * plotWidth;
  const cursorX = px(clock);
  // A failed attempt's slash sits just after its end, like a completed
  // one's check; where a tick is narrower than the slash and its gap (phone
  // widths), it would touch the retry a tick later, so it sits on the end.
  const tight = plotWidth > 0 && plotWidth / end < 16;
  const titleOf = (id: string) =>
    plan.steps.find((s) => s.id === id)?.title ?? id;
  const log = plan.steps.flatMap((step) =>
    (run.find((s) => s.id === step.id)?.history ?? []).map((span) => ({
      step,
      span,
    })),
  );
  const attempts = run.reduce((sum, s) => sum + s.attempts, 0);

  /** Where an attempt or wait ends on the axis: its end, or now if open. */
  const endOf = (span: AttemptSpan, state: StepRun) =>
    span.endTick ??
    (span.outcome === "running" ? span.startTick + state.ticks : clock);

  return (
    <section
      className="run-ledger"
      aria-labelledby={titleId}
      data-advancing={advancing}
      data-scale-end={end}
      data-tight={tight || undefined}
    >
      <header className="run-ledger-head">
        <h2 id={titleId} className="monitor-heading">
          Run ledger
        </h2>
        <p>
          {started
            ? `Tick ${clock} · ${attempts} ${attempts === 1 ? "attempt" : "attempts"}`
            : "No attempts yet"}
        </p>
      </header>
      <div className="run-ledger-body">
        <ol className="run-ledger-lanes" aria-hidden="true">
          {plan.steps.map((step, index) => {
            const state = run.find((s) => s.id === step.id)!;
            // A wait released in the tick it began took no time: it stays
            // in the attempt log, not as a mark.
            const spans = state.history.filter(
              (span) =>
                !(
                  span.outcome === "blocked" &&
                  span.endTick !== null &&
                  span.endTick <= span.startTick
                ),
            );
            // Only the newest retry is labelled; earlier attempts keep
            // their caps, and the log lists every one.
            const latest = spans.filter((s) => s.attempt > 0).at(-1);
            const labelled = latest && latest.attempt > 1 ? latest : null;
            // Everything this lane prints, in px along the plot.
            const occupied: [number, number][] = [];
            for (const span of spans) {
              const from = px(span.startTick);
              const to = px(endOf(span, state));
              if (span.outcome === "blocked" && span.endTick === null) {
                occupied.push([from, Math.max(to, from + 6)]);
                occupied.push([to + 10, to + 10 + WAIT_LABEL]);
                continue;
              }
              occupied.push([from, Math.max(to, from + 2)]);
              if (span.outcome === "succeeded")
                occupied.push([to + 3, to + 13]);
              if (span.outcome === "failed")
                occupied.push(tight ? [to - 4, to + 4] : [to + 3, to + 13]);
            }
            if (labelled) {
              const to = px(endOf(labelled, state));
              occupied.push([to + 16, to + 16 + ATTEMPT_LABEL]);
            }
            const broken = occupied.some(
              ([left, right]) =>
                left < cursorX + 1 + CLEAR && right > cursorX - CLEAR,
            );
            return (
              <li key={step.id} className="run-ledger-lane" data-step={step.id}>
                <span className="run-ledger-name">
                  <b>{index + 1}</b>
                  <span>{shortStepTitle(step)}</span>
                </span>
                <span className="run-ledger-track">
                  {started &&
                    (broken ? ["above", "below"] : ["whole"]).map((part) => (
                      <i
                        key={part}
                        className="run-ledger-cursor"
                        data-part={part}
                        style={{ "--at": at(clock) } as CSSProperties}
                      />
                    ))}
                  {spans.map((span, i) => {
                    const open = span.endTick === null;
                    const style = {
                      "--from": at(span.startTick),
                      "--to": at(endOf(span, state)),
                    } as CSSProperties;
                    return (
                      <span
                        key={i}
                        className={`run-ledger-bar is-${span.outcome}`}
                        data-attempt={span.attempt || undefined}
                        data-open={open || undefined}
                        data-start={span.startTick}
                        style={style}
                      >
                        {span.outcome === "succeeded" && (
                          <svg className="run-ledger-cap" viewBox="0 0 10 10">
                            <path d="M1.5 5.2L4 7.6L8.6 2.4" />
                          </svg>
                        )}
                        {span.outcome === "failed" && (
                          <svg className="run-ledger-cap" viewBox="0 0 10 12">
                            <path d="M2.5 10.5L7.5 1.5" />
                          </svg>
                        )}
                        {span.outcome === "blocked" && open && (
                          <>
                            <svg
                              className="run-ledger-bracket"
                              viewBox="0 0 6 12"
                            >
                              <path d="M5.25 0.75H1V11.25H5.25" />
                            </svg>
                            <span className="run-ledger-wait">waiting</span>
                          </>
                        )}
                      </span>
                    );
                  })}
                  {labelled && (
                    <span
                      className="run-ledger-attempt"
                      style={
                        {
                          "--to": at(endOf(labelled, state)),
                        } as CSSProperties
                      }
                    >
                      attempt {labelled.attempt}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <div className="run-ledger-axis" ref={plot}>
          <DimensionHead
            scale={scale}
            placement="below"
            words="simulated ticks · 1 tick = 900 ms of local simulation, not model runtime"
          />
        </div>
      </div>
      {/* The timeline's table: always on the page, never behind a
          disclosure, so every attempt and wait is readable as a row. */}
      <div className="run-ledger-log" role="group" aria-labelledby={logId}>
        <h3 id={logId} className="monitor-heading">
          Attempt log
        </h3>
        {log.length ? (
          <div className="run-ledger-table">
            <table>
              <caption className="sr-only">
                Every simulated attempt and wait, in plan order
              </caption>
              <thead>
                <tr>
                  <th scope="col">Step</th>
                  <th scope="col">Attempt</th>
                  <th scope="col">Ticks</th>
                  <th scope="col">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {log.map(({ step, span }, i) => (
                  <tr key={i} data-step={step.id}>
                    <th scope="row">{titleOf(step.id)}</th>
                    <td>{span.attempt ? span.attempt : "Wait"}</td>
                    <td className="run-ledger-ticks">{tickWords(span)}</td>
                    <td>{outcomeWords(span)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="monitor-fine">No attempts yet.</p>
        )}
      </div>
    </section>
  );
}
