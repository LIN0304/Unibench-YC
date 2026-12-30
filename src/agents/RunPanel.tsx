/*
 * Under the pictures: the real thing. Where the page is served by the local
 * server it starts a run on this computer and follows it; elsewhere it says
 * in two lines how to get there. Nothing runs before the reader presses it.
 */
import { useEffect, useRef, useState } from "react";
import { Check, Play as PlayIcon, Square } from "lucide-react";
import { Copy } from "./Copy";
import type { Run } from "./play";
import { ask, tasks } from "./routing";
import type { Local } from "./routing";

const SOON = 900;

export function RunPanel({
  local,
  task,
  run,
  onTask,
  onRun,
}: {
  local: Local | null;
  task: string;
  run: Run | null;
  onTask: (id: string) => void;
  onRun: (run: Run | null) => void;
}) {
  const one = tasks.find(({ id }) => id === task) ?? tasks[0];
  const [goal, setGoal] = useState(one.goal);
  const [folder, setFolder] = useState("");
  const [write, setWrite] = useState(false);
  const [problem, setProblem] = useState("");
  const [asked, setAsked] = useState(false);
  const live = run?.status === "running" || run?.status === "waiting";
  useEffect(() => setGoal(one.goal), [one]);

  // While it runs the page asks for news; it stops with the run.
  const tell = useRef(onRun);
  tell.current = onRun;
  // One that runs already is followed: the reader may have reloaded the
  // page, or have started it from a terminal.
  const none = !run;
  useEffect(() => {
    if (!local || !none) return;
    let gone = false;
    void ask<{ runs: Pick<Run, "id" | "status">[] }>("/api/runs")
      .then(({ runs }) =>
        runs.find(({ status }) => ["running", "waiting"].includes(status)),
      )
      .then((found) => found && ask<Run>(`/api/runs/${found.id}`))
      .then((found) => {
        if (!gone && found && ["running", "waiting"].includes(found.status))
          tell.current(found);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [local, none]);
  const id = live ? run.id : null;
  useEffect(() => {
    if (!id) return;
    let timer = 0;
    let gone = false;
    const look = async () => {
      try {
        const news = await ask<Run>(`/api/runs/${id}`);
        if (!gone) tell.current(news);
      } catch {
        if (!gone) setProblem("The local server does not answer.");
      }
      if (!gone) timer = window.setTimeout(() => void look(), SOON);
    };
    timer = window.setTimeout(() => void look(), SOON);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [id]);
  const send = async (path: string, body: unknown) => {
    setAsked(true);
    setProblem("");
    try {
      onRun(await ask<Run>(path, body));
      return true;
    } catch (error) {
      setProblem((error as Error).message);
      return false;
    } finally {
      setAsked(false);
    }
  };

  if (!local)
    return (
      <div className="agents-real">
        <h2>Run it for real.</h2>
        <p>
          On your computer, with your own Claude Code, Codex, API keys or any
          command.
        </p>
        <Copy text="npm run dev" label="Start it" />
        <Copy
          text={`./unibench run ${one.id} "${one.goal}"`}
          label="Or from a terminal"
        />
      </div>
    );
  const ready = local.settings.models.filter(
    ({ id: model, on }) => on && local.states[model]?.ready,
  ).length;
  const last = run && [...run.steps].reverse().find(({ output }) => output);
  return (
    <div className="agents-real">
      <h2>{live ? "It is running." : "Run it for real."}</h2>
      {run ? (
        <>
          {last && (
            <div className="agents-answer">
              <h3>{last.title}</h3>
              <pre tabIndex={0}>{last.output}</pre>
            </div>
          )}
          <p className="agents-where">
            Everything is kept in <code>{run.folder}</code>
          </p>
          <div className="agents-do">
            {run.status === "waiting" && (
              <button
                className="cs-button primary"
                disabled={asked}
                onClick={() =>
                  void send(`/api/runs/${run.id}`, { action: "approve" })
                }
              >
                <Check size={17} aria-hidden="true" /> Approve
              </button>
            )}
            {live ? (
              <button
                className="cs-button"
                disabled={asked}
                onClick={() =>
                  void send(`/api/runs/${run.id}`, { action: "stop" })
                }
              >
                <Square size={15} aria-hidden="true" /> Stop
              </button>
            ) : (
              <button className="cs-button" onClick={() => onRun(null)}>
                Another one
              </button>
            )}
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send("/api/runs", {
              ...{ task: one.id, goal, write },
              ...(folder.trim() ? { folder: folder.trim() } : {}),
            }).then((started) => {
              if (started) window.scrollTo({ top: 0, behavior: "smooth" });
            });
          }}
        >
          <label>
            What kind of job
            <select
              value={one.id}
              onChange={(event) => onTask(event.target.value)}
            >
              {tasks.map(({ id: key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            What should be done
            <textarea
              rows={3}
              maxLength={8000}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
            />
          </label>
          <label>
            In this folder
            <input
              className="cs-input"
              value={folder}
              placeholder="A new, empty one"
              onChange={(event) => setFolder(event.target.value)}
            />
          </label>
          <label className="agents-check">
            <input
              type="checkbox"
              checked={write}
              onChange={(event) => setWrite(event.target.checked)}
            />
            It may change files there
          </label>
          <button
            className="cs-button primary"
            disabled={asked || !ready || !goal.trim()}
          >
            <PlayIcon size={16} aria-hidden="true" /> Start
          </button>
          <p>
            {ready
              ? `${ready} of your models can run here now. This uses your own accounts and may cost money.`
              : "None of your models can run here yet. The Score router page says what is missing."}
          </p>
        </form>
      )}
      {problem && (
        <p className="agents-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
