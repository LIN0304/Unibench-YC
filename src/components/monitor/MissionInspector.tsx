/*
 * One step, opened: everything it has done so far, line by line, and why it
 * went to this model. In a rehearsal the reader may break it, and see the
 * next best model take over, or give it to another one.
 */
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Ellipsis,
  FileText,
  Pencil,
  RotateCcw,
  Search,
  Terminal,
  TriangleAlert,
  X,
} from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { inkOf } from "../../agents/pictures";
import { YOU, actWords, orderOf } from "../../agents/play";
import type { ActKind, Play } from "../../agents/play";
import { kindOf } from "../../agents/routing";
import type { Settings } from "../../agents/routing";
import { whyOf } from "../../agents/why";
import { listOf, nameOf } from "../../lib/taskPlan";
import type { Moment, StepIs } from "../../lib/taskPlan";
import { AgentCell } from "./MissionRoom";

const icons: Record<ActKind, typeof Ellipsis> = {
  think: Ellipsis,
  search: Search,
  read: FileText,
  run: Terminal,
  write: Pencil,
  fail: X,
};
const states: Record<StepIs, string> = {
  queued: "Waits",
  running: "At work",
  waiting: "Your turn",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};
/** The best few are enough to see why. */
const SHOWN = 4;

export interface Steering {
  /** The step that was broken, and the models given by hand. */
  breaks: Record<string, number>;
  given: Record<string, string>;
  onBreak: (step: string, broken: boolean) => void;
  onGive: (step: string, model: string | null) => void;
}

export function MissionInspector({
  play,
  moment,
  step: at,
  settings,
  steering,
  onStep,
  onRouter,
}: {
  play: Play;
  moment: Moment;
  step: number;
  settings: Settings;
  /** Only a rehearsal can be steered. */
  steering: Steering | null;
  onStep: (step: number) => void;
  onRouter: () => void;
}) {
  const step = play.steps[at];
  const now = moment.steps[at];
  const mine = step.agent === YOU;
  const before = listOf(step.after.map((i) => play.steps[i].title));
  const next = listOf(
    play.steps.filter(({ after }) => after.includes(at)).map((s) => s.title),
  );
  /* ---- What it did -------------------------------------------------------- */
  const log = useRef<HTMLOListElement>(null);
  const done = step.acts.slice(0, now.acts);
  useEffect(() => {
    const box = log.current;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  }, [now.acts, at]);
  /* ---- Why this model ------------------------------------------------------ */
  const kind = step.kind ? kindOf(step.kind) : undefined;
  const given = steering?.given[step.id];
  const ranked = step.route;
  /** In a rehearsal the way to choose is the one that is set now. */
  const value = Boolean(steering) && settings.rule.mode === "value";
  const score = (id: string) =>
    ranked?.models.find((model) => model.id === id)?.score ?? null;
  const rows = ranked ? orderOf(settings, ranked).slice(0, SHOWN) : [];
  const broken = steering ? steering.breaks[step.id] !== undefined : false;
  return (
    <article
      className="step-card"
      style={{ "--ink": inkOf(step.agent) } as CSSProperties}
      aria-label={`Step ${at + 1}: ${step.title}`}
    >
      <header>
        <AgentCell agent={step.agent} maker={now.model?.maker} size={48} />
        <div>
          <p>
            Step {at + 1} of {play.steps.length}
            <em data-is={now.is}>{states[now.is]}</em>
          </p>
          <h3>{step.title}</h3>
          <p>
            {nameOf(play, step.agent)}
            {now.model && `, ${now.model.name}`}
          </p>
        </div>
      </header>
      {mine ? (
        <p className="step-you">
          The agents stop here until you have said yes. Nobody else can.
        </p>
      ) : (
        <>
          <ol
            className="step-log"
            ref={log}
            tabIndex={0}
            aria-label="What it did"
          >
            {done.map((act, i) => {
              const Icon = icons[act.kind];
              return (
                <li
                  key={i}
                  data-kind={act.kind}
                  data-on={
                    (now.is === "running" && i === done.length - 1) || undefined
                  }
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{act.text || actWords[act.kind][0]}</span>
                </li>
              );
            })}
            {!done.length && (
              <li data-none>
                {before ? `It waits for: ${before.toLowerCase()}` : "Not yet"}
              </li>
            )}
          </ol>
          {now.is === "done" && step.result && (
            <p className="step-result">{step.result}</p>
          )}
        </>
      )}
      {kind && ranked && rows.length > 0 && (
        <section>
          <h4>
            {now.broke
              ? `${step.tries[now.broke - 1].model?.name ?? "The first"} gave up.`
              : given
                ? "You gave it away."
                : `Why ${rows[0].name}?`}
          </h4>
          <p>
            {now.broke
              ? `The next best at “${kind.name}” took over by itself.`
              : given
                ? "Only here. Your scores stay as they are."
                : whyOf(ranked, kind, value, Boolean(settings.lead))}
            {step.skipped?.length
              ? ` Not on this computer: ${listOf(step.skipped.map(({ name }) => name))}.`
              : ""}
          </p>
          <ul>
            {rows.map((model) => {
              const points = score(model.id);
              const has = now.model?.name === model.name;
              return (
                <li
                  key={model.id}
                  data-has={has || undefined}
                  data-good={ranked.good.includes(model.id) || undefined}
                >
                  <button
                    disabled={!steering || has}
                    aria-label={
                      has
                        ? `${model.name} has it`
                        : `Give this step to ${model.name}`
                    }
                    onClick={() =>
                      steering?.onGive(
                        step.id,
                        model.id === rows[0].id ? null : model.id,
                      )
                    }
                  >
                    <CompanyMark provider={model.maker} size={20} />
                    <span>
                      {model.name}
                      {value && model.price !== null && (
                        <small>${model.price}</small>
                      )}
                    </span>
                    <em>{has ? "has it" : steering ? "give" : ""}</em>
                    <output>{points ?? "–"}</output>
                    <i style={{ "--v": `${points ?? 0}%` } as CSSProperties} />
                  </button>
                </li>
              );
            })}
          </ul>
          <button className="step-link" onClick={onRouter}>
            Change the scores
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </section>
      )}
      {(before || next) && (
        <dl>
          {before && (
            <div>
              <dt>Comes from</dt>
              <dd>{before}</dd>
            </div>
          )}
          {next && (
            <div>
              <dt>Goes to</dt>
              <dd>{next}</dd>
            </div>
          )}
        </dl>
      )}
      <footer>
        {steering && !mine && (
          <button
            className="cs-hex step-break"
            onClick={() => steering.onBreak(step.id, !broken)}
          >
            {broken ? (
              <>
                <RotateCcw size={16} aria-hidden="true" /> Mend it
              </>
            ) : (
              <>
                <TriangleAlert size={16} aria-hidden="true" /> Make it fail
              </>
            )}
          </button>
        )}
        <span>
          <button
            className="cs-hex"
            aria-label="The step before"
            disabled={at === 0}
            onClick={() => onStep(at - 1)}
          >
            <ArrowLeft size={18} />
          </button>
          <button
            className="cs-hex"
            aria-label="The next step"
            disabled={at === play.steps.length - 1}
            onClick={() => onStep(at + 1)}
          >
            <ArrowRight size={18} />
          </button>
        </span>
      </footer>
    </article>
  );
}
