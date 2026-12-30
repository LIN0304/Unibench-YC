/*
 * When: one lane for each agent, a block for each step, filled as far as it
 * has come. A model that gave up keeps its own part of the block, in red. A
 * press on a block opens its step.
 */
import type { CSSProperties } from "react";
import { CompanyMark } from "../CompanyMark";
import { inkOf, minutes } from "../../agents/pictures";
import { YOU } from "../../agents/play";
import type { Play } from "../../agents/play";
import { nameOf } from "../../lib/taskPlan";
import type { Moment } from "../../lib/taskPlan";

export function RunLedger({
  play,
  moment,
  chosen,
  onStep,
}: {
  play: Play;
  moment: Moment;
  chosen: number | null;
  onStep: (step: number) => void;
}) {
  const { total, steps, agents } = play;
  const share = (time: number) => `${((time / total) * 100).toFixed(3)}%`;
  const lanes = [...agents.keys(), YOU].filter((agent) =>
    steps.some((step) => step.agent === agent),
  );
  return (
    <div className="mission-lanes">
      <ol aria-label="When each agent was at work">
        {lanes.map((agent) => (
          <li key={agent} style={{ "--ink": inkOf(agent) } as CSSProperties}>
            <span>{nameOf(play, agent)}</span>
            <div>
              {steps.map((step, i) => {
                if (step.agent !== agent || step.start === Infinity)
                  return null;
                const { is, broke } = moment.steps[i];
                const long = Math.max(0.001, step.end - step.start);
                return (
                  <button
                    key={step.id}
                    aria-label={`${step.title}, ${is}${broke ? `, ${broke} model gave up` : ""}`}
                    aria-pressed={chosen === i}
                    data-is={is}
                    style={{ left: share(step.start), width: share(long) }}
                    onClick={() => onStep(i)}
                  >
                    <i
                      style={
                        {
                          "--from": step.start / total,
                          "--long": long / total,
                        } as CSSProperties
                      }
                    />
                    {step.tries.map(
                      ({ end }, n) =>
                        end !== undefined &&
                        n < broke && (
                          <b
                            key={n}
                            style={{
                              width: `${(((end - step.start) / long) * 100).toFixed(2)}%`,
                            }}
                          />
                        ),
                    )}
                    {step.model && long / total > 0.055 && (
                      <CompanyMark
                        provider={moment.steps[i].model?.maker ?? ""}
                        size={16}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
      <p aria-hidden="true">
        <span>Start</span>
        <span>
          {play.unit === "second"
            ? minutes(total)
            : `${Math.round(total)} things long`}
        </span>
      </p>
    </div>
  );
}
