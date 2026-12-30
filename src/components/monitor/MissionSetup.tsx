/*
 * From a rehearsal to the real thing: the job runs on the owner's computer
 * (agents/RunPanel.tsx), its plan can be taken along as a file, and the same
 * steps stand here once as a plain list, for those who read rather than look.
 */
import { ArrowDownToLine, ArrowRight } from "lucide-react";
import { RunPanel } from "../../agents/RunPanel";
import type { Play, Run } from "../../agents/play";
import type { Local } from "../../agents/routing";
import { listOf, nameOf } from "../../lib/taskPlan";

export function MissionSetup({
  play,
  local,
  task,
  run,
  onTask,
  onRun,
  onExport,
  onRouter,
}: {
  play: Play;
  local: Local | null;
  task: string;
  run: Run | null;
  onTask: (id: string) => void;
  onRun: (run: Run | null) => void;
  onExport: () => void;
  onRouter: () => void;
}) {
  return (
    <section className="mission-end" aria-label="Take it further">
      <RunPanel {...{ local, task, run, onTask, onRun }} />
      <div className="mission-take">
        <h2>Take the plan along.</h2>
        <div className="agents-do">
          <button className="cs-hex" onClick={onExport}>
            <ArrowDownToLine size={16} aria-hidden="true" /> Export plan
          </button>
          <button className="cs-hex" onClick={onRouter}>
            Change who gets what <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        <details>
          <summary>The plan as a list</summary>
          <ol>
            {play.steps.map((step) => (
              <li key={step.id}>
                <strong>{step.title}</strong> {nameOf(play, step.agent)}
                {step.model && `, ${step.model.name}`}
                {step.after.length > 0 &&
                  `, after: ${listOf(step.after.map((i) => play.steps[i].title)).toLowerCase()}`}
              </li>
            ))}
          </ol>
          {!run && (
            <p>
              This is a rehearsal: no model is called, and what each step says
              is made up. Who gets which step is not: it follows the scores on
              the Score router page.
            </p>
          )}
        </details>
      </div>
    </section>
  );
}
