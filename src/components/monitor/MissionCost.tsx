/*
 * The same job with two teams: chosen by score, and chosen by value. Each
 * column is as high as its team costs, a part for each agent, so what the
 * second saves is the room above it. A press on a column takes that way.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { CompanyMark } from "../CompanyMark";
import { PixelNumber } from "../../cosmic/PixelNumber";
import { billOf, versus } from "../../agents/cost";
import type { Bill } from "../../agents/cost";
import { inkOf } from "../../agents/pictures";
import { taskOf } from "../../agents/play";
import { kindOf } from "../../agents/routing";
import type { Rule, Settings } from "../../agents/routing";
import { ruleWords } from "../../agents/why";
import { useReducedMotion } from "../../lib/motion";
import { useSeen } from "../../lib/useSeen";
import { listOf } from "../../lib/taskPlan";

const modes = ["best", "value"] as const;
const WITHIN = [2, 5, 10, 20];
const HIGH = 400;
/** A name and who it is need this much. */
const LINE = 42;
const GLIDE = 720;

/** Numbers that go to where they are told to, all together. */
function useGlide(target: number[], still: boolean) {
  const [shown, setShown] = useState(target);
  const at = useRef(target);
  const goal = target.join();
  useEffect(() => {
    const to = goal.split(",").map(Number);
    const from = at.current;
    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      const t = still ? 1 : Math.min(1, Math.max(0, now - began) / GLIDE);
      const eased = 1 - (1 - t) ** 4;
      at.current = to.map(
        (v, i) => (from[i] ?? 0) + (v - (from[i] ?? 0)) * eased,
      );
      setShown(at.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    if (still) step(began);
    else frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [goal, still]);
  return shown;
}
/** Names beside their parts, none over another. */
function spread(middles: number[]) {
  const at = middles.map((y) => y);
  for (let i = 1; i < at.length; i += 1)
    at[i] = Math.max(at[i], at[i - 1] + LINE);
  for (let i = at.length - 1, top = HIGH - LINE / 2; i >= 0; i -= 1) {
    at[i] = Math.min(at[i], top);
    top = at[i] - LINE;
  }
  return at;
}

export function MissionCost({
  task,
  agents,
  settings,
  onRule,
}: {
  task: string;
  agents: readonly string[];
  settings: Settings;
  onRule: (rule: Rule) => void;
}) {
  const { rule } = settings;
  const bills = useMemo(
    () => modes.map((mode) => billOf(taskOf(task), settings, mode)),
    [task, settings],
  );
  const { less, words } = versus(bills[0], bills[1]);
  const priced = less !== null;
  const size = (bill: Bill, i: number) =>
    priced ? bill.shares[i].cost : bill.shares[i].amount;
  const most = Math.max(
    1,
    ...bills.map((bill) =>
      bill.shares.reduce((sum, _, i) => sum + size(bill, i), 0),
    ),
  );
  const [come, setCome] = useState(false);
  const frame = useSeen((seen) => seen && setCome(true));
  const reduced = useReducedMotion();
  const highs = useGlide(
    bills.flatMap((bill) =>
      bill.shares.map((_, i) =>
        come || reduced ? (size(bill, i) / most) * HIGH : 0,
      ),
    ),
    reduced,
  );
  const n = agents.length;
  const columns = modes.map((_, side) => {
    const own = highs.slice(side * n, side * n + n);
    let y = HIGH - own.reduce((sum, h) => sum + h, 0);
    const parts = own.map((h) => {
      const part = { y, h };
      y += h;
      return part;
    });
    return {
      parts,
      top: parts[0].y,
      at: spread(parts.map((p) => p.y + p.h / 2)),
    };
  });
  const names = (side: 0 | 1) => (
    <ul data-side={side ? "right" : "left"}>
      {bills[side].shares.map(({ agent, model }, i) => (
        <li key={agent} style={{ top: columns[side].at[i] }}>
          <b>{model?.name}</b>
          <small>{agents[agent]}</small>
        </li>
      ))}
    </ul>
  );
  const column = (side: 0 | 1) => (
    <button
      className="cost-column"
      aria-label={`${ruleWords[modes[side]]}: ${bills[side].shares
        .map(({ agent, model }) => `${agents[agent]}, ${model?.name}`)
        .join("; ")}`}
      aria-pressed={rule.mode === modes[side]}
      onClick={() => onRule({ ...rule, mode: modes[side] })}
    >
      {columns[side].parts.map(({ y, h }, i) => {
        const { agent, model } = bills[side].shares[i];
        const mark = Math.min(26, h - 5);
        return (
          <span
            key={agent}
            style={
              {
                ...{ top: y, height: Math.max(0, h - 2) },
                "--ink": inkOf(agent),
              } as CSSProperties
            }
          >
            {model && mark > 8 && (
              <CompanyMark provider={model.maker} size={Math.round(mark)} />
            )}
          </span>
        );
      })}
    </button>
  );
  /** What was set on the router's page is there too. */
  const steps = [...new Set([...WITHIN, rule.within])].sort((a, b) => a - b);
  const unpriced = [...new Set(bills.flatMap((bill) => bill.unpriced))];
  const unscored = [...new Set(bills.flatMap((bill) => bill.unscored))];
  return (
    <section className="mission-cost" aria-label="What it costs">
      <h2>{words}</h2>
      <div className="cost-picture" ref={frame} style={{ height: HIGH }}>
        {names(0)}
        {column(0)}
        <div className="cost-between">
          <svg
            viewBox={`0 0 100 ${HIGH}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {agents.map((name, i) => {
              const [a, b] = [columns[0].parts[i], columns[1].parts[i]];
              const [a2, b2] = [
                a.y + Math.max(0, a.h - 2),
                b.y + Math.max(0, b.h - 2),
              ];
              return (
                <path
                  key={name}
                  fill={inkOf(i)}
                  d={`M0 ${a.y}C50 ${a.y} 50 ${b.y} 100 ${b.y}V${b2}C50 ${b2} 50 ${a2} 0 ${a2}Z`}
                />
              );
            })}
          </svg>
        </div>
        {column(1)}
        {names(1)}
        {priced && less > 0 && (
          <p className="cost-less" style={{ height: columns[1].top }}>
            <PixelNumber key={less}>{`−${less}%`}</PixelNumber>
          </p>
        )}
      </div>
      <div
        className="cost-ways"
        role="group"
        aria-label="How the team is chosen"
      >
        {modes.map((mode) => (
          <button
            key={mode}
            aria-pressed={rule.mode === mode}
            onClick={() => onRule({ ...rule, mode })}
          >
            {ruleWords[mode]}
          </button>
        ))}
      </div>
      <div className="cost-good">
        <p id="cost-good">Good enough: how many points below the best?</p>
        <div role="group" aria-labelledby="cost-good">
          {steps.map((within) => (
            <button
              key={within}
              aria-pressed={rule.within === within}
              onClick={() => onRule({ ...rule, within })}
            >
              {within}
            </button>
          ))}
        </div>
      </div>
      <p className="cost-note">
        {priced
          ? "List prices, for the same amount of work."
          : `No price is known for ${listOf(unpriced)}, so the columns show the work, not the cost.`}
        {unscored.length > 0 &&
          ` Nobody has a score for “${listOf(unscored.map((id) => kindOf(id).name))}”, so it is not in the points.`}
      </p>
    </section>
  );
}
