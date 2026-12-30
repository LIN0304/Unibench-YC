"""What the page asks of this computer: the owner's scores, and their runs."""

from datetime import datetime, timezone
import os

from .runners import runner_state, version_of

_versions = {}


def versions():
    """Which of the two agents are installed; asked once while the server runs."""
    for name in ("claude", "codex"):
        if not _versions.get(name):
            _versions[name] = version_of(name)
    return dict(_versions)


def router_view(router):
    settings = router.settings()
    states = {model["id"]: runner_state(model, router.api_of(model)) for model in settings["models"]}
    names = {api["key"] for api in map(router.api_of, settings["models"]) if api and api["key"]}
    return {
        "version": 1,
        "saved": router.saved(),
        "settings": settings,
        "states": states,
        "found": versions(),
        # Whether a key is there, never what it is.
        "keys": {name: bool(os.environ.get(name)) for name in sorted(names)},
    }


def answer(runs, path, data=None):
    """(status, body) for one request; `data` is there when something changes."""
    router = runs.router
    try:
        if path == "/api/router":
            if data is not None:
                router.save(data, datetime.now(timezone.utc).isoformat(timespec="seconds"))
            return 200, router_view(router)
        if path == "/api/runs":
            if data is None:
                return 200, {"runs": runs.listing()}
            return 202, runs.start(data)
        run_id = path.removeprefix("/api/runs/")
        if data is not None:
            return 200, runs.tell(run_id, data.get("action"))
        run = runs.get(run_id)
        return (200, run) if run else (404, {"error": "No such run on this computer"})
    except RuntimeError as error:
        return 409, {"error": str(error)}
    except ValueError as error:
        return 400, {"error": str(error)[:300]}
