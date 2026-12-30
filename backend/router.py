"""The score router: which model gets which kind of work.

The scores are the owner's. They set them on the Score router page or with
`./unibench score`, and they stay on this computer (`.unibench/router.json`).
Until a kind of work has a score of theirs, the public test named in
`data/router/start.json` stands in for it, and every answer says which of the
two decided. Keys are never read from, written to or returned by this module:
the settings hold the name of an environment variable, nothing else.

Two ways to choose. By score ("best"): the best one gets the work, and where
several are too close to call, companies share it. By value ("value"): whoever
is good enough counts, and the cheapest of them gets it. The page follows the
same rule (`src/agents/routing.ts`).
"""

import json
import math
import os
from pathlib import Path
import re
import shlex

from scripts.pipeline_io import write_atomic

ROOT = Path(__file__).resolve().parents[1]
HOME = ".unibench"
MAX_SETTINGS_BYTES = 256 * 1024
RUNNERS = ("claude", "codex", "api", "command")
FORMATS = ("anthropic", "openai")
MODES = ("best", "value")
# 95 in 100 times the true difference lies this many standard errors around.
SURE = 1.96
# A test of few questions is unsure of much: this far apart is no tie.
APART = 10
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
KEY_NAME = re.compile(r"[A-Z][A-Z0-9_]{2,63}")
# Options that switch off the permission checks of Claude Code or Codex.
NO_CHECKS = re.compile(r"danger|bypass|yolo|skip-permission|no-sandbox", re.IGNORECASE)
MODEL_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,119}")


def load_start(root=ROOT):
    return json.loads((Path(root) / "data/router/start.json").read_text())


def public_numbers(root, start):
    """What Epoch AI measured for the starter models, by model and kind of work: scores, their errors, prices."""
    data = json.loads((Path(root) / "data/independent/models.json").read_text())
    by_name = {model["name"]: model for model in data["models"]}
    numbers, errors, prices = {}, {}, {}
    for model in start["models"]:
        found = by_name.get(model["name"], {})
        measured = {kind["id"]: found["scores"][kind["test"]] for kind in start["kinds"]
                    if kind.get("test") in found.get("scores", {})}
        numbers[model["id"]] = {kind: int(score[0] + 0.5) for kind, score in measured.items()}
        errors[model["id"]] = {kind: score[1] or 0 for kind, score in measured.items()}
        prices[model["id"]] = found["price"][0] if found.get("price") else None
    return numbers, errors, prices


def starting_settings(root=ROOT):
    start = load_start(root)
    *_, prices = public_numbers(root, start)
    return {
        "version": 1,
        "models": [{**model, "price": prices[model["id"]], "on": True} for model in start["models"]],
        "scores": {},
        "rule": {"mode": "best", "within": 5},
        "lead": "",
    }


def _text(value, name, maximum, empty=True):
    if not isinstance(value, str) or len(value) > maximum or (not value.strip() and not empty):
        raise ValueError(f"{name} must be text of at most {maximum} characters")
    if any(ord(character) < 32 for character in value):
        raise ValueError(f"{name} must be one line")
    return value.strip()


def _api(value):
    if not isinstance(value, dict) or set(value) - {"url", "format", "key"}:
        raise ValueError("An API needs an address, a format and the name of its key")
    url = _text(value.get("url", ""), "The API address", 300, empty=False).rstrip("/")
    local = re.match(r"http://(127\.0\.0\.1|localhost)(:\d{1,5})?(/|$)", url)
    if not (re.match(r"https://[A-Za-z0-9.-]+(:\d{1,5})?(/|$)", url) or local):
        raise ValueError("The API address must start with https://, or with http://localhost")
    if value.get("format") not in FORMATS:
        raise ValueError("The API format is anthropic or openai")
    key = _text(value.get("key", ""), "The name of the key", 64)
    if key and not KEY_NAME.fullmatch(key):
        raise ValueError("Give the name of the environment variable that holds the key, not the key itself")
    if not key and not local:
        raise ValueError("Name the environment variable that holds the key")
    return {"url": url, "format": value["format"], "key": key}


def clean(data, start):
    """The settings, checked field by field. Raises ValueError in plain words."""
    allowed = {"version", "models", "scores", "rule", "lead", "updatedAt"}
    if not isinstance(data, dict) or set(data) - allowed:
        raise ValueError("Unknown settings")
    if data.get("version", 1) != 1:
        raise ValueError("These settings are from another version")
    kinds = {kind["id"] for kind in start["kinds"]}
    listed = data.get("models")
    if not isinstance(listed, list) or not 1 <= len(listed) <= 40:
        raise ValueError("Keep between 1 and 40 models")
    models, seen = [], set()
    for model in listed:
        fields = {"id", "name", "maker", "runner", "model", "price", "on", "api", "command", "extra"}
        if not isinstance(model, dict) or set(model) - fields:
            raise ValueError("Unknown model settings")
        key = model.get("id")
        if not isinstance(key, str) or not ID.fullmatch(key) or key in seen:
            raise ValueError("Every model needs its own name")
        seen.add(key)
        runner = model.get("runner")
        if runner not in RUNNERS:
            raise ValueError("A model runs with Claude Code, Codex, an API or a command")
        name = _text(model.get("model", ""), "The model name", 120)
        if name and not MODEL_NAME.fullmatch(name):
            raise ValueError("The model name has a character no model name has")
        price = model.get("price")
        if price is not None and (type(price) not in (int, float) or not 0 <= price <= 10000):
            raise ValueError("A price is in dollars for a million tokens")
        kept = {
            "id": key,
            "name": _text(model.get("name", ""), "The name", 80, empty=False),
            "maker": _text(model.get("maker", ""), "The maker", 60),
            "runner": runner,
            "model": name,
            "price": price,
            "on": model.get("on", True) is True,
        }
        if model.get("api") is not None:
            kept["api"] = _api(model["api"])
        if model.get("command"):
            command = _text(model["command"], "The command", 500)
            if not shlex.split(command):
                raise ValueError("The command is empty")
            kept["command"] = command
        if model.get("extra"):
            extra = _text(model["extra"], "The extra options", 300)
            shlex.split(extra)
            if NO_CHECKS.search(extra):
                raise ValueError("UniBench does not switch off the permission checks of Claude Code or Codex")
            kept["extra"] = extra
        models.append(kept)
    scores = data.get("scores", {})
    if not isinstance(scores, dict):
        raise ValueError("Scores are kept by model")
    kept_scores = {}
    for key, by_kind in scores.items():
        if key not in seen:
            continue
        if not isinstance(by_kind, dict) or set(by_kind) - kinds:
            raise ValueError("A score is for one of the kinds of work")
        for value in by_kind.values():
            if type(value) is not int or not 0 <= value <= 100:
                raise ValueError("A score is a whole number from 0 to 100")
        if by_kind:
            kept_scores[key] = dict(by_kind)
    rule = data.get("rule", {})
    if not isinstance(rule, dict) or set(rule) - {"mode", "within"} or rule.get("mode", "best") not in MODES:
        raise ValueError("The rule is best or value")
    within = rule.get("within", 5)
    if type(within) is not int or not 0 <= within <= 50:
        raise ValueError("Good enough is 0 to 50 points below the best")
    lead = data.get("lead", "")
    if lead and lead not in seen:
        lead = ""
    return {
        "version": 1,
        "models": models,
        "scores": kept_scores,
        "rule": {"mode": rule.get("mode", "best"), "within": within},
        "lead": lead,
        **({"updatedAt": data["updatedAt"]} if isinstance(data.get("updatedAt"), str) else {}),
    }


def checked_in(task, start):
    """The kinds whose work is looked at in a job, for its checker to be another."""
    checks = {kind["id"] for kind in start["kinds"] if kind.get("checks")}
    by_id = {step["id"]: step for step in task["steps"]}
    return sorted({by_id[before]["kind"] for step in task["steps"] if step.get("kind") in checks
                   for before in step["after"] if by_id[before].get("kind")})


def team_of(settings, start, public, errors=None, ready=None, checked=None):
    """Who gets which kind of work, and why. One team for all kinds: who gets
    one depends on who has the others.

    `ready` leaves out a model that cannot run on this computer now; without
    it every model that is switched on counts. `checked` are the kinds a
    checker looks at in one job; without it, all it may ever look at.
    """
    on = [model for model in settings["models"] if model["on"]]
    usable = [model for model in on if ready is None or ready(model)]
    place = {model["id"]: index for index, model in enumerate(on)}
    price = {model["id"]: math.inf if model["price"] is None else model["price"] for model in on}
    company = {model["id"]: model["maker"] or model["id"] for model in on}
    by_value, within = settings["rule"]["mode"] == "value", settings["rule"]["within"]
    jobs = []
    for kind in start["kinds"]:
        scores, mine = {}, True
        for numbers in (settings["scores"], public):
            scores = {model["id"]: numbers.get(model["id"], {}).get(kind["id"]) for model in on}
            scores = {key: value for key, value in scores.items() if value is not None}
            if scores:
                break
            mine = False
        scored = sorted((model["id"] for model in usable if model["id"] in scores),
                        key=lambda key: (-scores[key], price[key], place[key]))

        def error(key):
            return 0 if mine else (errors or {}).get(key, {}).get(kind["id"], 0)

        def enough(key):
            behind = scores[scored[0]] - scores[key]
            if by_value:
                return behind <= within
            return behind <= min(APART, SURE * math.sqrt(error(scored[0]) ** 2 + error(key) ** 2))

        good = [key for key in scored if enough(key)]
        # First what only one can do, then what is left to share, then what
        # nobody has a score for; the check comes last, when it is known whose
        # work it looks at.
        turn = 2 if not scores else 3 if kind.get("checks") else 1 if len(good) > 1 else 0
        jobs.append((turn, kind, mine, scores, scored, good))
    team, work = {}, {}
    for _, kind, mine, scores, scored, good in sorted(jobs, key=lambda job: job[0]):
        if not scores:
            lead = _lead(settings, usable, team, start)
            order = sorted((model["id"] for model in usable), key=lambda key: (key != lead, place[key]))
            route = {"source": "lead", "why": "lead"}
        elif not scored:
            order, route = [], {"source": "yours" if mine else "public", "why": "best"}
        else:
            makers = {company[team[one]["models"][0]["id"]] for one in (checked or kind.get("checks", ()) if "checks" in kind else ())
                      if team.get(one, {}).get("models")}

            def made(key):
                return company[key] in makers

            def turn_of(key):
                if by_value:
                    return (price[key], made(key), -scores[key], place[key])
                return (made(key), work.get(company[key], 0), -scores[key], price[key], place[key])

            ranked = sorted(good, key=turn_of)
            first = ranked[0]
            # By value the next one is the next cheapest, by score the next best.
            order = ranked + [key for key in scored if key not in good] if by_value \
                else [first] + [key for key in scored if key != first]
            if by_value:
                why = "cheap" if price[first] < price[scored[0]] else "best"
            elif len(good) < 2:
                why = "best"
            else:
                why = "eyes" if not made(first) and any(made(key) for key in good) else "close"
            route = {"source": "yours" if mine else "public", "why": why}
        team[kind["id"]] = {"kind": kind["id"], **route, "good": good,
                            "models": [{"id": key, "score": scores.get(key)} for key in order]}
        if order:
            work[company[order[0]]] = work.get(company[order[0]], 0) + 1
    return team


def _lead(settings, usable, team, start):
    """The one the owner named, else the one that plans."""
    ids = [model["id"] for model in usable]
    if settings["lead"] in ids:
        return settings["lead"]
    plans = team.get(start["kinds"][0]["id"], {}).get("models")
    return plans[0]["id"] if plans else next(iter(ids), "")


def route(settings, kind, start, public, errors=None, ready=None):
    """The models for one kind of work, best first, and what decided."""
    if kind not in {one["id"] for one in start["kinds"]}:
        raise ValueError(f"Unknown kind of work: {kind}")
    return team_of(settings, start, public, errors, ready)[kind]


def lead_of(settings, start, public, errors=None):
    """The model that plans, and gets what nobody has a score for."""
    return _lead(settings, [model for model in settings["models"] if model["on"]],
                 team_of(settings, start, public, errors), start)


class Router:
    """The settings on this computer."""

    def __init__(self, root=ROOT, home=None):
        self.root = Path(root)
        self.home = Path(home or os.environ.get("UNIBENCH_HOME") or self.root / HOME)
        self.path = self.home / "router.json"
        self.start = load_start(self.root)
        self.public, self.errors, self.prices = public_numbers(self.root, self.start)

    def saved(self):
        return self.path.is_file()

    def settings(self):
        if not self.saved():
            return starting_settings(self.root)
        if self.path.stat().st_size > MAX_SETTINGS_BYTES:
            raise ValueError("The saved scores are too large to read")
        return clean(json.loads(self.path.read_text()), self.start)

    def save(self, data, now):
        settings = {**clean(data, self.start), "updatedAt": now}
        write_atomic(self.path, (json.dumps(settings, ensure_ascii=False, indent=2) + "\n").encode())
        return settings

    def api_of(self, model):
        """How to reach a model's API: its own settings, or its maker's usual address."""
        return model.get("api") or self.start["api"].get(model["maker"])

    def team(self, ready=None, task=None):
        checked = checked_in(task, self.start) if task else None
        return team_of(self.settings(), self.start, self.public, self.errors, ready, checked)

    def route(self, kind, ready=None):
        return route(self.settings(), kind, self.start, self.public, self.errors, ready)
