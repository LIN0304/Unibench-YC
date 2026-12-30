# Run UniBench on your own computer

You set the scores. They decide which model gets which kind of work, by the best score or by the best value, through Claude Code, Codex, an API or any command. Everything here runs on your computer, on macOS, Linux or WSL; the public site has no runner behind it.

## Start

You need Node.js 20 or newer, Python 3.10 or newer, and at least one of the runners below.

```sh
npm ci
npm run dev
```

Then open the [Score router](http://127.0.0.1:4317/dashboard?view=router) and the [Agent monitor](http://127.0.0.1:4317/dashboard?view=monitor). Both servers listen on this computer only.

## Set the scores

The **Score router** page is the back office. Pick a kind of work (plan, find, count, build, look, write, check) and give each model 0 to 100. The coloured bar is the one that gets the work.

- **Your scores win.** As soon as one model has a score of yours for a kind of work, only your scores count for it. A model you gave no score is out for that work.
- **Until then a public test stands in**, one that Epoch AI ran; the white line on a bar marks it. For checking it is a test of finding mistakes in pictures, the nearest there is. Writing has no public test, so it goes to the *lead*: the model that plans, or the one you name.
- **Off is out.** A model that is switched off gets nothing. Where the first one cannot run or fails, the step goes to the next.

### Two ways to choose

The switch is on the Agent monitor (*Everything*) and on the Score router. It is one setting for both pages, the terminal and real runs.

| | Who gets the work |
| --- | --- |
| **Best score** | The best one. Models that are too close to call share the work between their companies: the one whose company has the least to do gets it, then the higher score, then the lower price. A check goes, among those that are close, to a company that did not make what is checked. |
| **Best value** | First all that are good enough: at most as many points below the best as you say (5, until you change it). Then the cheapest of them. |

*Too close to call* means that the difference is within the margin of error of the two test results (95 in 100), and never more than 10 points. Your own scores have no margin: only equal ones are shared. Nobody gets work only because of their company: a model that is clearly better keeps it.

On your own computer only models that can run there are in the team. The run keeps who would have had a step, and why they could not.

The cost shown on the Agent monitor is a comparison, not a bill: list prices for output, times the things a rehearsal does. What a real run cost is in its file, where the runner tells it.

The same from a terminal:

```sh
./unibench rule value --within 5              # the cheapest good one; or: rule best
./unibench scores                             # your scores, and who gets what
./unibench score "Claude Opus 5.6" build 95   # set one; - clears it
./unibench route build                        # who gets building now (--json for a script)
```

Scores set on the public site stay in that browser. Under **Use it anywhere**, copy *Bring these scores along* and paste it into the terminal, or save them as a file and run `./unibench load scores.json`. If the settings name a command or extra options, it prints them.

## Choose what runs a model

Press a model on the Score router page.

| Runner | What it needs | What is started |
| --- | --- | --- |
| **Claude Code** | `claude`, signed in | `claude -p --output-format stream-json`, with reading and searching allowed, and editing only where you say so |
| **Codex** | `codex`, signed in | `codex exec --json`, in its read-only sandbox, or `workspace-write` where you say so |
| **API** | an address, the model's exact name, and the *name* of the variable that holds the key | one request in Anthropic's or OpenAI's format; most other providers speak one of the two |
| **Command** | any program that answers on its output | your line, with `{prompt}` and `{model}` filled in; without `{prompt}` the task goes in on standard input |

Put keys in the terminal that starts UniBench, for example `export MY_API_KEY=…`. No page asks for a key, and none is written down, shown or put in a log.

The names of models change. UniBench ships only names it knows; where a field is empty, the runner's own usual model is used, or the page says that a name is missing.

## Run a job

On the **Agent monitor** page, scroll to *Run it for real*, say what should be done and press *Start*. The picture follows the real run: who works, what they do, what they hand over. Nothing starts by itself. Under *Everything* the same run has its map, its hand-over room and its time lanes, and any step opens to what it did. A run that is still going, one started from a terminal too, is found again when the page is opened or reloaded.

From a terminal, or from inside Claude Code or Codex:

```sh
./unibench run report "Compare the two newest models for a small shop"
./unibench run fix "The login button does nothing" --folder ~/my-app --write
./unibench ask write "Make this paragraph shorter: …"
```

- A job is `report`, `build` or `fix`. Its steps stand in [`data/router/start.json`](../data/router/start.json).
- **It waits for you** before the last step. Approve on the page, or answer `y` in the terminal; `--yes` skips the wait. Where nobody can answer, it stops there and keeps what it has.
- **It works in a new, empty folder** unless you name one, and it changes files in yours only with `--write` or the tick on the page.
- One job at a time. *Stop*, or Ctrl-C, ends it.

To have Claude Code or Codex use the router by themselves, put a line in the `CLAUDE.md` or `AGENTS.md` of your project:

```md
For a step that another model may do better, run `/path/to/unibench ask <plan|find|count|build|look|write|check> "<the task>"`.
```

## Where things are kept

`.unibench/` in this folder, or the folder in `UNIBENCH_HOME`. Git leaves it alone.

| File | What |
| --- | --- |
| `router.json` | your scores, models and rule |
| `runs/<id>.json` | what happened in a run: steps, models, things done, tokens and, where the runner tells it, the cost |
| `runs/<id>/work` | the files of a run that had no folder of yours |

Runs stay there until you delete them.

## What it costs, and what can go wrong

- A run uses your own accounts and may cost money. Give Claude Code a limit for each step with the extra option `--max-budget-usd 2`.
- UniBench never switches off the permission checks of Claude Code or Codex, and refuses extra options that do. A **command** of your own has the rights you have: use only programs you trust.
- What a model finds on the web goes to the next step as text. Read the result before you approve it, above all where files may be changed.
- The local server answers this computer only, and only its own page may start a run.

The rules are in [`backend/router.py`](../backend/router.py), [`backend/runners.py`](../backend/runners.py) and [`backend/runs.py`](../backend/runs.py); [`tests/test_local_router.py`](../tests/test_local_router.py) and [`tests/router.test.ts`](../tests/router.test.ts) hold the page and the computer to the same choice.
