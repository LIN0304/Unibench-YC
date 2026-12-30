/*
 * The Score router: the owner's back office. They say how good each model is
 * at each kind of work; the best one gets the job (routing.ts). Kept on this
 * computer where the local server answers, else in this browser, and one
 * line carries it from there to the computer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { ArrowRight, ChevronDown, Plus, RotateCcw, X } from "lucide-react";
import { CompanyMark } from "../components/CompanyMark";
import type { View } from "../lib/views";
import { CellStage, useCellRoom } from "../pulse/CellStage";
import { Copy } from "./Copy";
import { flowOf, modelInk } from "./flow";
import {
  ask,
  keepSettings,
  keptSettings,
  kindOf,
  kinds,
  leadOf,
  makersApi,
  publicNumbers,
  readLocal,
  readSettings,
  startSettings,
  teamOf,
} from "./routing";
import type { Local, RouterModel, RunnerId, Settings } from "./routing";
import { ruleWords, whyOf } from "./why";
import "../pulse/tale.css";
import "../quiet-shell.css";
import "./agents.css";

const runners: Record<RunnerId, string> = {
  claude: "Claude Code",
  codex: "Codex",
  api: "API",
  command: "Any command",
};
const LATER = 450;

export default function RouterPage({
  titleRef,
  onNavigate,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onNavigate: (view: View) => void;
}) {
  const [settings, setSettings] = useState(keptSettings);
  const [local, setLocal] = useState<Local | null>(null);
  const [kind, setKind] = useState(kinds[0].id);
  const [open, setOpen] = useState("");
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState<"" | "computer" | "browser">("");
  const [room, measure] = useCellRoom();
  const here = useRef(false);
  const later = useRef(0);
  useEffect(() => {
    void readLocal().then((found) => {
      if (!found) return;
      here.current = true;
      setLocal(found);
      setSettings(found.settings);
    });
    return () => clearTimeout(later.current);
  }, []);

  /** Shown at once, saved a moment later: a slider says much on its way. */
  const change = useCallback((next: Settings) => {
    setSettings(next);
    setSaved("");
    clearTimeout(later.current);
    later.current = window.setTimeout(() => {
      setProblem("");
      if (!here.current) {
        if (keepSettings(next)) setSaved("browser");
        else setProblem("This browser keeps nothing; copy your scores below.");
        return;
      }
      ask<Local>("/api/router", next)
        .then((found) => {
          setLocal(found);
          setSaved("computer");
        })
        .catch((error: Error) => setProblem(error.message));
    }, LATER);
  }, []);
  const setModel = (id: string, part: Partial<RouterModel>) =>
    change({
      ...settings,
      models: settings.models.map((model) =>
        model.id === id ? { ...model, ...part } : model,
      ),
    });
  const setScore = (id: string, score: number | null) => {
    const own = { ...settings.scores[id] };
    if (score === null) delete own[kind];
    else own[kind] = score;
    change({ ...settings, scores: { ...settings.scores, [id]: own } });
  };

  const picture = useMemo(
    () => (room.w ? flowOf(settings, room) : null),
    [settings, room],
  );
  const now = kindOf(kind);
  const team = useMemo(() => teamOf(settings), [settings]);
  const ranked = team[kind];
  const byValue = settings.rule.mode === "value";
  const winner = settings.models.find(({ id }) => id === ranked.models[0]?.id);
  const on = settings.models.filter((model) => model.on);
  const mine = ranked.source === "yours";
  const anyPublic = on.some(
    ({ id }) => publicNumbers[id]?.[kind] !== undefined,
  );

  return (
    <div className="agents router">
      <section className="router-top">
        <div>
          <h1 ref={titleRef} tabIndex={-1}>
            You set the scores.
          </h1>
          <p>The {byValue ? "cheapest good" : "best"} one gets the job.</p>
        </div>
        <CellStage
          fits
          picture={picture}
          w={room.w}
          label={kinds
            .map(({ id, name }) => {
              const best = team[id].models[0]?.id;
              return `${name} goes to ${settings.models.find((model) => model.id === best)?.name ?? "nobody"}`;
            })
            .join(". ")}
          onRoom={measure}
        />
      </section>

      <section className="router-part">
        <div className="router-kinds" role="group" aria-label="Kind of work">
          {kinds.map(({ id, name }) => {
            const best = team[id].models[0]?.id;
            const maker = settings.models.find((one) => one.id === best)?.maker;
            return (
              <button
                key={id}
                aria-pressed={id === kind}
                onClick={() => setKind(id)}
              >
                {maker && <CompanyMark provider={maker} size={16} />}
                {name}
              </button>
            );
          })}
        </div>
        <h2>
          {winner
            ? `${now.name} goes to ${winner.name}.`
            : "Switch a model on first."}
        </h2>
        <p>
          {now.what}{" "}
          {winner && whyOf(ranked, now, byValue, Boolean(settings.lead))}
          {mine
            ? " Only your scores count here."
            : ranked.source === "public" &&
              " Until you set a score, a public test stands in."}
        </p>
        <ul className="router-scores">
          {on.map((model) => {
            const own = settings.scores[model.id]?.[kind];
            const test = publicNumbers[model.id]?.[kind];
            const value = own ?? (mine ? 0 : (test ?? 0));
            const wins = model.id === winner?.id;
            return (
              <li
                key={model.id}
                data-wins={wins || undefined}
                data-own={own !== undefined || undefined}
                style={
                  {
                    "--v": `${value}%`,
                    "--ink": modelInk(settings, model.id),
                    ...(test === undefined ? {} : { "--test": `${test}%` }),
                  } as CSSProperties
                }
              >
                <CompanyMark provider={model.maker} size={22} />
                <span className="router-name">
                  {model.name}
                  {wins && <em>gets it</em>}
                </span>
                <output>
                  {own ?? (mine || test === undefined ? "–" : test)}
                </output>
                <span className="router-bar">
                  <i />
                  {test !== undefined && <b title={`Public test: ${test}`} />}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={value}
                    aria-label={`${model.name}, ${now.name}`}
                    aria-valuetext={
                      own === undefined ? "No score of yours" : `${own}`
                    }
                    onChange={(event) =>
                      setScore(model.id, Number(event.target.value))
                    }
                  />
                </span>
                <button
                  aria-label={`Clear your score for ${model.name}`}
                  disabled={own === undefined}
                  onClick={() => setScore(model.id, null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="agents-do">
          {anyPublic && (
            <button
              className="cs-hex"
              onClick={() =>
                change({
                  ...settings,
                  scores: Object.fromEntries(
                    settings.models.map(({ id }) => {
                      const test = publicNumbers[id]?.[kind];
                      return [
                        id,
                        {
                          ...settings.scores[id],
                          ...(test === undefined ? {} : { [kind]: test }),
                        },
                      ];
                    }),
                  ),
                })
              }
            >
              Start from the public test
            </button>
          )}
          <p role="status">
            {problem ||
              (saved === "computer"
                ? "Saved on this computer."
                : saved === "browser"
                  ? "Saved in this browser."
                  : "")}
          </p>
        </div>
      </section>

      <section className="router-part">
        <h2>Two ways to choose.</h2>
        <div role="group" aria-label="Rule">
          {(["best", "value"] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={settings.rule.mode === mode}
              onClick={() =>
                change({ ...settings, rule: { ...settings.rule, mode } })
              }
            >
              {ruleWords[mode]}
            </button>
          ))}
        </div>
        <p>
          {byValue
            ? "First all that are good enough, then the cheapest of them."
            : "Too close to call? Then companies share the work, and one that did not make it checks it."}
        </p>
        {settings.rule.mode === "value" && (
          <label className="router-line">
            <span>
              Good is up to <strong>{settings.rule.within}</strong> points below
              the best
            </span>
            <input
              type="range"
              min={0}
              max={30}
              value={settings.rule.within}
              onChange={(event) =>
                change({
                  ...settings,
                  rule: { mode: "value", within: Number(event.target.value) },
                })
              }
            />
          </label>
        )}
        <label className="router-line">
          <span>Work nobody has a score for goes to</span>
          <select
            value={leadOf(settings)}
            onChange={(event) =>
              change({ ...settings, lead: event.target.value })
            }
          >
            {on.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="router-part">
        <h2>How each one runs.</h2>
        <p>Claude Code, Codex, an API, or any command you like.</p>
        <ul className="router-models">
          {settings.models.map((model) => (
            <ModelRow
              key={model.id}
              model={model}
              state={local?.states[model.id]}
              keys={local?.keys}
              open={open === model.id}
              onOpen={() => setOpen(open === model.id ? "" : model.id)}
              onChange={(part) => setModel(model.id, part)}
              onRemove={() =>
                change({
                  ...settings,
                  models: settings.models.filter(({ id }) => id !== model.id),
                })
              }
            />
          ))}
        </ul>
        <AddModel
          settings={settings}
          onAdd={(model) => {
            change({ ...settings, models: [...settings.models, model] });
            setOpen(model.id);
          }}
        />
      </section>

      <section className="router-part">
        <h2>{local ? "Use it anywhere." : "Take it to your computer."}</h2>
        <p>
          The same scores work from a terminal, from Claude Code and from Codex.
        </p>
        {!local && <Copy text="npm run dev" label="Start UniBench there" />}
        <Copy
          text={'./unibench ask build "Fix the login bug"'}
          label="Let the best one do it"
        />
        {!local && (
          <Copy
            text={`./unibench load '${JSON.stringify(settings).replaceAll("'", "\\u0027")}'`}
            label="Bring these scores along"
          />
        )}
        <Exchange
          settings={settings}
          onLoad={(next) => {
            if (next) change(next);
            else setProblem("That file holds no scores.");
          }}
        />
        <button className="tale-next" onClick={() => onNavigate("monitor")}>
          <strong>Watch them work.</strong>
          <span>
            See who gets each step of a job.
            <ArrowRight size={20} aria-hidden="true" />
          </span>
        </button>
      </section>
    </div>
  );
}

function ModelRow({
  model,
  state,
  keys,
  open,
  onOpen,
  onChange,
  onRemove,
}: {
  model: RouterModel;
  state?: { ready: boolean; why: string };
  keys?: Record<string, boolean>;
  open: boolean;
  onOpen: () => void;
  onChange: (part: Partial<RouterModel>) => void;
  onRemove: () => void;
}) {
  const api = model.api ?? makersApi[model.maker];
  const field = (
    label: string,
    value: string,
    set: (to: string) => void,
    hint = "",
  ) => (
    <label>
      {label}
      <input
        className="cs-input"
        value={value}
        placeholder={hint}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );
  const setApi = (part: Partial<NonNullable<typeof api>>) =>
    onChange({
      api: {
        ...(api ?? { url: "https://", format: "openai", key: "" }),
        ...part,
      },
    });
  return (
    <li data-off={!model.on || undefined}>
      <button className="router-model" aria-expanded={open} onClick={onOpen}>
        <CompanyMark provider={model.maker} size={24} />
        <span>
          <strong>{model.name}</strong>
          <small data-ready={(model.on && state?.ready) || undefined}>
            {!model.on
              ? "Off"
              : state && !state.ready
                ? state.why
                : `${runners[model.runner]}${state ? ", ready" : ""}`}
          </small>
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <button
        className="router-switch"
        role="switch"
        aria-checked={model.on}
        aria-label={`Use ${model.name}`}
        onClick={() => onChange({ on: !model.on })}
      />
      {open && (
        <div className="router-how">
          <div role="group" aria-label={`What runs ${model.name}`}>
            {(Object.keys(runners) as RunnerId[]).map((id) => (
              <button
                key={id}
                aria-pressed={model.runner === id}
                onClick={() => onChange({ runner: id })}
              >
                {runners[id]}
              </button>
            ))}
          </div>
          {model.runner === "command" ? (
            field(
              "The command. {prompt} is the task, {model} the name",
              model.command ?? "",
              (command) => onChange({ command }),
              "mycli --model {model} {prompt}",
            )
          ) : (
            <>
              {field(
                model.runner === "api"
                  ? "Its exact name in the API"
                  : "Its name there, or empty for the usual one",
                model.model,
                (to) => onChange({ model: to.trim() }),
              )}
              {model.runner !== "api" &&
                field(
                  "Extra options",
                  model.extra ?? "",
                  (extra) => onChange({ extra }),
                  model.runner === "claude" ? "--max-budget-usd 2" : "",
                )}
            </>
          )}
          {model.runner === "api" && (
            <>
              {field("Address", api?.url ?? "", (url) =>
                setApi({ url: url.trim() }),
              )}
              <label>
                Speaks like
                <select
                  value={api?.format ?? "openai"}
                  onChange={(event) => setApi({ format: event.target.value })}
                >
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                </select>
              </label>
              {field(
                "The NAME of the variable with the key",
                api?.key ?? "",
                (key) =>
                  setApi({ key: key.toUpperCase().replace(/[^A-Z0-9_]/g, "") }),
                "MY_API_KEY",
              )}
              <p>
                {api?.key && keys?.[api.key]
                  ? `${api.key} is set on this computer.`
                  : "The key itself stays in your terminal. This page never asks for it."}
              </p>
            </>
          )}
          <button className="cs-hex" onClick={onRemove}>
            Remove {model.name}
          </button>
        </div>
      )}
    </li>
  );
}

function AddModel({
  settings,
  onAdd,
}: {
  settings: Settings;
  onAdd: (model: RouterModel) => void;
}) {
  const [name, setName] = useState("");
  const id = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const taken = settings.models.some((model) => model.id === id);
  return (
    <form
      className="router-add"
      onSubmit={(event) => {
        event.preventDefault();
        if (!id || taken) return;
        const like = settings.models.find(
          (model) =>
            model.name.split(/[- ]/)[0].toLowerCase() ===
            name.trim().split(/[- ]/)[0].toLowerCase(),
        );
        onAdd({
          ...{ id, name: name.trim(), maker: like?.maker ?? "" },
          ...{ runner: like?.runner ?? "command", model: "", price: null },
          on: true,
        });
        setName("");
      }}
    >
      <input
        className="cs-input"
        value={name}
        maxLength={80}
        aria-label="Name of another model"
        placeholder="Another model"
        onChange={(event) => setName(event.target.value)}
      />
      <button className="cs-hex" disabled={!id || taken}>
        <Plus size={17} aria-hidden="true" /> Add
      </button>
    </form>
  );
}

/** The scores as a file, out and in, and back to the beginning. */
function Exchange({
  settings,
  onLoad,
}: {
  settings: Settings;
  onLoad: (settings: Settings | null) => void;
}) {
  const [sure, setSure] = useState(false);
  return (
    <div className="agents-do">
      <button
        className="cs-hex"
        onClick={() => {
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(settings, null, 2)], {
              type: "application/json",
            }),
          );
          const link = document.createElement("a");
          link.href = url;
          link.download = "unibench-scores.json";
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        Save as a file
      </button>
      <label className="cs-hex router-file">
        Open a file
        <input
          type="file"
          accept="application/json,.json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void file?.text().then((text) => onLoad(readSettings(text)));
          }}
        />
      </label>
      <button
        className="cs-hex"
        onBlur={() => setSure(false)}
        onClick={() => {
          if (sure) onLoad(startSettings());
          setSure(!sure);
        }}
      >
        <RotateCcw size={15} aria-hidden="true" />{" "}
        {sure ? "Yes, clear all my scores" : "Start over"}
      </button>
    </div>
  );
}
