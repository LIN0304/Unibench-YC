"""Runs a job on this computer: every step goes to the model the router names.

One run at a time. It starts only when the owner starts it, waits for them at
the step called "you", and stops when they say so. What happened is kept in
`.unibench/runs/<id>.json`, the files in `.unibench/runs/<id>/work` or in the
folder the owner chose.
"""

from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import secrets
import threading
import time

from scripts.pipeline_io import write_atomic

from .runners import Failed, Stopped, perform, redact, runner_state

RUN_ID = re.compile(r"\d{8}-\d{6}-[0-9a-f]{4}")
MAX_ACTS = 400
MAX_HANDED = 24_000
KEPT_RUNS = 50


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def words_for(step, steps, goal, agents):
    """What a model is told: the goal, its own step and what it was handed."""
    role = next((agent["name"] for agent in agents if agent["id"] == step["agent"]), "a helper")
    parts = [f"You are the {role} in a small team. The goal of the whole job:", goal, "",
             f"Your step: {step['title']}. {step.get('do', '')}".strip()]
    seen, queue, handed = set(), list(step["after"]), []
    by_id = {one["id"]: one for one in steps}
    while queue:
        before = by_id[queue.pop(0)]
        if before["id"] in seen:
            continue
        seen.add(before["id"])
        if before["agent"] == "you":
            queue += before["after"]
        elif before.get("output"):
            handed.append(before)
    for before in handed:
        text = before["output"]
        if len(text) > MAX_HANDED:
            text = text[:MAX_HANDED] + "\n[cut here: the rest was too long to hand over]"
        parts += ["", f"Handed to you from \"{before['title']}\":", text]
    parts += ["", "Do this step only. Your answer is handed to the next one, so give the result itself."]
    return "\n".join(parts)


class Runs:
    def __init__(self, router, perform=perform, state=runner_state, workers=2):
        self.router = router
        self.home = router.home / "runs"
        self.perform, self.state, self.workers = perform, state, workers
        self.lock = threading.RLock()
        self.active = None
        self.stop = threading.Event()
        self.answer = threading.Event()
        self.approved = False
        self.thread = None

    # ---- What the page and the command line ask ------------------------------
    def listing(self):
        runs = []
        for path in sorted(self.home.glob("*.json"), reverse=True)[:KEPT_RUNS]:
            try:
                run = json.loads(path.read_text())
            except (OSError, ValueError):
                continue
            runs.append({key: run.get(key) for key in ("id", "goal", "name", "status", "startedAt", "endedAt")}
                        | {"steps": len(run.get("steps", [])),
                           "done": sum(step["status"] == "done" for step in run.get("steps", []))})
        return runs

    def get(self, run_id):
        if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
            return None
        with self.lock:
            if self.active and self.active["id"] == run_id:
                return json.loads(json.dumps(self.active))
        path = self.home / f"{run_id}.json"
        if not path.is_file():
            return None
        run = json.loads(path.read_text())
        if run["status"] in ("running", "waiting"):
            # The server that ran it is gone.
            run["status"] = "stopped"
        return run

    def start(self, data):
        """Starts a job of the list, or one question of one kind. Gives the run."""
        if not isinstance(data, dict) or set(data) - {"task", "kind", "goal", "folder", "write", "approve"}:
            raise ValueError("A run has a task or a kind of work, a goal and a folder")
        goal = data.get("goal")
        if not isinstance(goal, str) or not goal.strip() or len(goal) > 8000:
            raise ValueError("Say what should be done, in at most 8,000 characters")
        start = self.router.start
        if data.get("kind"):
            kind = next((one for one in start["kinds"] if one["id"] == data["kind"]), None)
            if not kind:
                raise ValueError("Unknown kind of work")
            task = {"id": "one", "name": kind["name"], "agents": [{"id": "one", "name": "Helper"}],
                    "steps": [{"id": "one", "title": kind["name"], "agent": "one", "kind": kind["id"], "after": [], "do": kind["what"]}]}
        else:
            task = next((one for one in start["tasks"] if one["id"] == data.get("task")), None)
            if not task:
                raise ValueError("Unknown task")
        run_id = f"{datetime.now(timezone.utc):%Y%m%d-%H%M%S}-{secrets.token_hex(2)}"
        folder = data.get("folder") or ""
        if folder:
            if not isinstance(folder, str) or len(folder) > 1000:
                raise ValueError("The folder is a path on this computer")
            place = Path(folder).expanduser()
            if not place.is_absolute() or not place.is_dir():
                raise ValueError("That folder is not on this computer. Give its whole path")
        else:
            place = self.home / run_id / "work"
        settings = self.router.settings()
        states = {model["id"]: self.state(model, self.router.api_of(model)) for model in settings["models"]}
        # Who would have it, and who has it with what can run here now.
        wished = self.router.team(task=task)
        team = self.router.team(ready=lambda model: states[model["id"]]["ready"], task=task)
        steps = []
        for step in task["steps"]:
            made = {key: step.get(key) for key in ("id", "title", "agent", "kind", "after", "do")}
            made |= {"status": "queued", "model": None, "route": None, "skipped": [], "tries": [], "acts": [],
                     "startedAt": None, "endedAt": None, "tokens": 0, "cost": None, "output": ""}
            if step["agent"] != "you":
                self.assign(made, settings, states, wished[step["kind"]], team[step["kind"]])
            steps.append(made)
        run = {"version": 1, "id": run_id, "task": task["id"], "name": task["name"], "goal": goal.strip(),
               "agents": task["agents"], "steps": steps, "folder": str(place), "write": data.get("write") is True,
               "status": "running", "error": "", "startedAt": now(), "endedAt": None, "seconds": 0}
        with self.lock:
            if self.active and self.active["status"] in ("running", "waiting"):
                raise RuntimeError("A run is already going. Stop it, or wait until it is done")
            place.mkdir(parents=True, exist_ok=True)
            self.active, self.approved = run, data.get("approve") is True
            self.stop.clear()
            self.answer.clear()
            self.keep()
            self.thread = threading.Thread(target=self.work, args=(run, settings), daemon=True)
            self.thread.start()
            return json.loads(json.dumps(run))

    def tell(self, run_id, action):
        """The owner's word on a run: approve it at "you", or stop it."""
        with self.lock:
            run = self.active
            if not run or run["id"] != run_id or run["status"] not in ("running", "waiting"):
                raise ValueError("This run is not going any more")
            if action == "approve":
                if run["status"] != "waiting":
                    raise ValueError("Nothing waits for you yet")
                self.approved = True
                self.answer.set()
            elif action == "stop":
                self.stop.set()
                self.answer.set()
            else:
                raise ValueError("Approve it or stop it")
        return self.get(run_id)

    def close(self):
        self.stop.set()
        self.answer.set()
        if self.thread:
            self.thread.join(8)

    # ---- The work ------------------------------------------------------------
    @staticmethod
    def assign(step, settings, states, wished, team):
        """The model for the step that can run here, and who was passed over."""
        step["route"] = team
        step["order"] = [one["id"] for one in team["models"]]
        for one in wished["models"]:
            if states[one["id"]]["ready"]:
                break
            step["skipped"].append({"model": one["id"], "why": states[one["id"]]["why"]})
        if not step["order"]:
            # Everyone with a score is missing here: anyone who can run takes it.
            step["order"] = [model["id"] for model in settings["models"]
                             if model["on"] and states[model["id"]]["ready"]]
        if not step["order"]:
            raise ValueError("No model on your list can run on this computer yet. "
                             "Install Claude Code or Codex, or set an API key, and look at the Score router page")
        step["model"] = step["order"][0]

    def keep(self):
        write_atomic(self.home / f"{self.active['id']}.json",
                     (json.dumps(self.active, ensure_ascii=False, indent=1) + "\n").encode())

    def work(self, run, settings):
        began = time.monotonic()
        by_id = {model["id"]: model for model in settings["models"]}
        steps = {step["id"]: step for step in run["steps"]}
        pool = ThreadPoolExecutor(max_workers=self.workers)
        going = {}

        def clock():
            return round(time.monotonic() - began, 1)

        def one(step):
            step["began"] = clock()
            for number, model_id in enumerate(step["order"][:2]):
                model = by_id[model_id]
                with self.lock:
                    step["model"] = model_id
                    if number:
                        # The next best takes over; its own acts follow the first one's.
                        self.keep()

                def act(kind, text):
                    with self.lock:
                        if len(step["acts"]) < MAX_ACTS:
                            step["acts"].append({"at": clock(), "kind": kind, "text": text})
                        run["seconds"] = clock()

                try:
                    answer, tokens, cost = self.perform(
                        model, self.router.api_of(model), words_for(step, run["steps"], run["goal"], run["agents"]),
                        run["folder"], run["write"], act, self.stop)
                except Failed as error:
                    with self.lock:
                        step["tries"].append({"model": model_id, "why": str(error), "at": clock()})
                    continue
                with self.lock:
                    step["output"], step["tokens"], step["cost"] = redact(answer), tokens, cost
                return True
            return False

        try:
            while True:
                with self.lock:
                    run["seconds"] = clock()
                    left = [step for step in run["steps"] if step["status"] != "done"]
                    if not left:
                        run["status"] = "done"
                        break
                    if self.stop.is_set():
                        raise Stopped
                    ready = [step for step in left if step["status"] == "queued"
                             and all(steps[before]["status"] == "done" for before in step["after"])]
                    for step in ready:
                        step["startedAt"] = now()
                        if step["agent"] == "you":
                            step["status"], step["began"] = "waiting", clock()
                        elif len(going) < self.workers:
                            step["status"] = "running"
                            going[pool.submit(one, step)] = step
                    waiting = next((step for step in left if step["status"] == "waiting"), None)
                    run["status"] = "waiting" if waiting and not going else "running"
                    self.keep()
                if going:
                    done, _ = wait(going, timeout=1, return_when=FIRST_COMPLETED)
                    for future in done:
                        step = going.pop(future)
                        good = future.result()
                        with self.lock:
                            step["status"], step["endedAt"], step["ended"] = "done" if good else "failed", now(), clock()
                            if not good:
                                run["status"] = "failed"
                                run["error"] = f"{step['title']}: {step['tries'][-1]['why']}"
                    if run["status"] == "failed":
                        self.stop.set()
                        break
                elif waiting:
                    if not self.approved:
                        self.answer.wait()
                    if self.stop.is_set():
                        raise Stopped
                    with self.lock:
                        waiting["status"], waiting["endedAt"], waiting["ended"] = "done", now(), clock()
                        run["status"], self.approved = "running", False
                        self.answer.clear()
        except Stopped:
            with self.lock:
                run["status"] = "stopped"
        except Exception as error:  # The page must hear of it, whatever it was.
            with self.lock:
                run["status"], run["error"] = "failed", f"UniBench could not go on: {str(error)[:200]}"
            self.stop.set()
        finally:
            pool.shutdown(wait=True)
            with self.lock:
                for step in run["steps"]:
                    if step["status"] in ("running", "waiting"):
                        step["status"], step["endedAt"], step["ended"] = "stopped", now(), clock()
                run["endedAt"], run["seconds"] = now(), clock()
                self.keep()
