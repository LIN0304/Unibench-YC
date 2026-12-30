/*
 * What is said while the job runs: work that changes hands, what each agent
 * says when it is through, a model that gives up, and the one question for
 * the reader. The newest stands lowest; older words fade out at the top.
 */
import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { inkOf } from "../../agents/pictures";
import { YOU } from "../../agents/play";
import type { Play } from "../../agents/play";
import { listOf, nameOf, saidIn } from "../../lib/taskPlan";
import type { Moment, Said } from "../../lib/taskPlan";

/** The last few; the rest is in the step's own card. */
const SHOWN = 7;

const ink = (agent: number) => ({ "--ink": inkOf(agent) }) as CSSProperties;

/** An agent as a cell of its colour, with the mark of the model it is. */
export function AgentCell({
  agent,
  maker,
  size = 30,
}: {
  agent: number;
  maker?: string;
  size?: number;
}) {
  return (
    <span
      className="agent-cell"
      style={{ ...ink(agent), "--size": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      {agent === YOU ? (
        <svg viewBox="0 0 24 24" width={size * 0.56}>
          <circle cx="12" cy="7.6" r="4.4" />
          <path d="M3.6 21a8.4 8.4 0 0 1 16.8 0z" />
        </svg>
      ) : maker ? (
        <CompanyMark provider={maker} size={Math.round(size * 0.58)} />
      ) : null}
    </span>
  );
}

export function MissionRoom({
  play,
  moment,
  now,
  asked,
  onApprove,
  onStep,
}: {
  play: Play;
  moment: Moment;
  now: number;
  /** The answer is on its way to the local server. */
  asked: boolean;
  onApprove: () => void;
  onStep: (step: number) => void;
}) {
  const said = saidIn(play).filter(({ at }) => at <= now);
  const maker = (step: number) => moment.steps[step].model?.maker;
  /** The company an agent worked with last, before or at this step. */
  const makerOf = (agent: number, step: number) =>
    play.steps
      .slice(0, step + 1)
      .filter((one) => one.agent === agent && one.model)
      .at(-1)?.model?.maker;
  const busy = moment.busy.filter((i) => play.steps[i].agent !== YOU);
  const line = (one: Said) => {
    const { agent } = play.steps[one.step];
    if (one.is === "hand")
      return (
        <button className="room-hand" onClick={() => onStep(one.step)}>
          <span className="room-pair">
            {one.from.map((from) => (
              <AgentCell
                key={from}
                {...{ agent: from, maker: makerOf(from, one.step - 1) }}
                size={26}
              />
            ))}
            <i
              style={
                {
                  "--from": inkOf(one.from[0]),
                  "--to": inkOf(one.who),
                } as CSSProperties
              }
            />
            <AgentCell agent={one.who} maker={maker(one.step)} size={26} />
          </span>
          <span>
            {listOf(one.from.map((from) => nameOf(play, from)))} to{" "}
            {nameOf(play, one.who)}: <b>{one.text}</b>
          </span>
        </button>
      );
    if (one.is === "ask") {
      const open = moment.steps[one.step].is === "waiting";
      return (
        <div className="room-ask" data-open={open || undefined}>
          <AgentCell agent={YOU} />
          <p>
            <strong>{open ? "Your word is next" : "You said yes"}</strong>
            <span>{open ? "All of them wait." : one.text}</span>
          </p>
          {open && (
            <button
              className="cs-button primary agents-yes"
              disabled={asked}
              onClick={onApprove}
            >
              <Check size={17} aria-hidden="true" /> Approve
            </button>
          )}
        </div>
      );
    }
    return (
      <button
        className="room-word"
        data-broke={one.is === "broke" || undefined}
        onClick={() => onStep(one.step)}
      >
        <AgentCell agent={agent} maker={maker(one.step)} />
        <span>
          <small>{nameOf(play, agent)}</small>
          {one.text}
        </span>
      </button>
    );
  };
  return (
    <div className="mission-room-box">
      <ol aria-label="What was said, the newest last">
        {said.slice(-SHOWN).map((one) => (
          <li key={one.id}>
            <div>{line(one)}</div>
          </li>
        ))}
        {!said.length && (
          <li key="none">
            <div>
              <p className="room-none">Nobody has said anything yet.</p>
            </div>
          </li>
        )}
      </ol>
      <p className="room-busy" aria-hidden="true">
        {busy.length > 0 ? (
          <>
            {busy.map((i) => (
              <AgentCell
                key={i}
                {...{ agent: play.steps[i].agent, maker: maker(i), size: 22 }}
              />
            ))}
            {listOf([
              ...new Set(busy.map((i) => nameOf(play, play.steps[i].agent))),
            ])}{" "}
            {busy.length > 1 ? "are" : "is"} at it
            <i />
            <i />
            <i />
          </>
        ) : moment.over ? (
          "All done"
        ) : moment.busy.length ? (
          "They wait for you"
        ) : null}
      </p>
    </div>
  );
}
