"""Four ways to have a model do one step: Claude Code, Codex, an API, any command.

Every runner takes the words of the step and gives back what the model said,
telling on the way what it does (`act`). Commands are started without a shell,
as a list of arguments, in the folder of the run. The settings never offer a
way round Claude Code's or Codex's own permission checks: a step may read, or,
if the owner says so, change files in that folder.
"""

import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import threading
import urllib.error
import urllib.request

MAX_OUTPUT = 200_000
MAX_LINE = 4 * 1024 * 1024
API_TIMEOUT = 600
READ_TOOLS = "Read,Glob,Grep,WebSearch,WebFetch"
WRITE_TOOLS = READ_TOOLS + ",Edit,Write"
# What a tool call counts as in the picture of a run.
CLAUDE_ACTS = {
    "Read": "read", "Glob": "read", "Grep": "read", "NotebookRead": "read",
    "WebSearch": "search", "WebFetch": "search",
    "Edit": "write", "Write": "write", "NotebookEdit": "write", "MultiEdit": "write",
}
CODEX_ACTS = {
    "command_execution": "run", "file_change": "write", "web_search": "search",
    "mcp_tool_call": "run", "tool_call": "run", "collab_tool_call": "run",
    "reasoning": "think", "todo_list": "think",
}
SECRET_NAME = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD)$")


class Failed(Exception):
    """The step did not get an answer; the message says why in plain words."""


class Stopped(Exception):
    """The owner stopped it."""


def redact(text):
    """Text without any key this process knows."""
    for name, value in os.environ.items():
        if len(value) >= 12 and SECRET_NAME.search(name) and value in text:
            text = text.replace(value, f"[{name}]")
    return text


def first_line(text, maximum=160):
    line = next((line.strip() for line in str(text).splitlines() if line.strip()), "")
    line = redact(line)
    return line if len(line) <= maximum else line[: maximum - 1] + "…"


def runner_state(model, api):
    """Whether this computer can run the model now, and what is missing."""
    runner = model["runner"]
    if runner in ("claude", "codex"):
        found = shutil.which(runner)
        name = "Claude Code" if runner == "claude" else "Codex"
        return {"ready": bool(found), "why": "" if found else f"{name} is not installed on this computer"}
    if runner == "command":
        command = shlex.split(model.get("command", ""))
        if not command:
            return {"ready": False, "why": "No command yet"}
        found = shutil.which(command[0])
        return {"ready": bool(found), "why": "" if found else f"{command[0]} is not on this computer"}
    if not api:
        return {"ready": False, "why": "No API address yet"}
    if not model["model"]:
        return {"ready": False, "why": "The API needs the model's exact name"}
    if api["key"] and not os.environ.get(api["key"]):
        return {"ready": False, "why": f"{api['key']} is not set"}
    return {"ready": True, "why": ""}


def version_of(name):
    path = shutil.which(name)
    if not path:
        return None
    try:
        done = subprocess.run([path, "--version"], capture_output=True, text=True, timeout=10, stdin=subprocess.DEVNULL)
        return first_line(done.stdout or done.stderr, 60) or "installed"
    except (OSError, subprocess.SubprocessError):
        return "installed"


def arguments(model, folder, write):
    """The command line for a model, and whether the words go in through it."""
    runner, name = model["runner"], model["model"]
    extra = shlex.split(model.get("extra", ""))
    if runner == "claude":
        return ["claude", "-p", "--output-format", "stream-json", "--verbose",
                "--permission-mode", "acceptEdits" if write else "dontAsk",
                "--allowedTools", WRITE_TOOLS if write else READ_TOOLS,
                *(["--model", name] if name else []), *extra]
    if runner == "codex":
        return ["codex", "exec", "--json", "--skip-git-repo-check", "--cd", str(folder),
                "--sandbox", "workspace-write" if write else "read-only",
                *(["--model", name] if name else []), *extra, "-"]
    raise ValueError("Only Claude Code and Codex have a fixed command")


class Reader:
    """Makes acts, an answer and its cost out of what a command prints."""

    def __init__(self, runner, act):
        self.runner, self.act = runner, act
        self.answer, self.tokens, self.cost, self.error = "", 0, None, ""

    def line(self, text):
        if self.runner == "command":
            if text.strip():
                if not self.answer:
                    self.act("write", first_line(text))
                if len(self.answer) < MAX_OUTPUT:
                    self.answer += text
            return
        try:
            event = json.loads(text)
        except ValueError:
            return
        if isinstance(event, dict):
            (self.claude if self.runner == "claude" else self.codex)(event)

    def claude(self, event):
        kind = event.get("type")
        if kind == "assistant":
            for block in (event.get("message") or {}).get("content") or []:
                if block.get("type") == "tool_use":
                    name = str(block.get("name", "tool"))
                    told = block.get("input") or {}
                    what = next((str(told[key]) for key in ("file_path", "pattern", "query", "url", "command", "description", "path")
                                 if told.get(key)), "")
                    self.act(CLAUDE_ACTS.get(name, "run"), first_line(f"{name} {what}"))
                elif block.get("type") == "text" and block.get("text", "").strip():
                    self.act("write", first_line(block["text"]))
        elif kind == "user":
            content = (event.get("message") or {}).get("content")
            for block in content if isinstance(content, list) else []:
                if isinstance(block, dict) and block.get("type") == "tool_result" and block.get("is_error"):
                    self.act("fail", "That did not work")
        elif kind == "result":
            usage = event.get("usage") or {}
            self.tokens = sum(value for key, value in usage.items()
                              if key in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
                              and type(value) is int)
            cost = event.get("total_cost_usd")
            self.cost = cost if type(cost) in (int, float) else None
            if event.get("is_error") or event.get("subtype") != "success":
                self.error = first_line(event.get("result") or event.get("subtype") or "Claude Code stopped early")
            else:
                self.answer = str(event.get("result") or "")[:MAX_OUTPUT]

    def codex(self, event):
        kind = event.get("type")
        item = event.get("item") or {}
        if kind == "item.completed" and item.get("type") == "agent_message":
            # The last message is the answer; earlier ones tell how it is going.
            self.answer = str(item.get("text", ""))[:MAX_OUTPUT]
            self.act("write", first_line(self.answer))
        elif kind == "item.completed" and item.get("type") in CODEX_ACTS:
            what = item.get("command") or item.get("query") or item.get("tool") or item.get("text") or ""
            if item.get("changes"):
                what = ", ".join(str(change.get("path", "")) for change in item["changes"][:3])
            failed = item.get("status") == "failed" or item.get("exit_code") not in (None, 0)
            self.act("fail" if failed else CODEX_ACTS[item["type"]], first_line(what))
        elif kind == "turn.completed":
            usage = event.get("usage") or {}
            # Cached tokens are part of the input already.
            self.tokens += sum(usage.get(key) or 0 for key in ("input_tokens", "output_tokens"))
        elif kind in ("turn.failed", "error"):
            told = event.get("error") or event
            self.error = first_line(told.get("message") or "Codex stopped early")


def run_command(command, words, folder, reader, stop, minutes):
    """Runs a command line by line until it ends, is stopped or takes too long."""
    try:
        child = subprocess.Popen(command, cwd=folder, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                                 start_new_session=True)
    except OSError as error:
        raise Failed(f"{command[0]} could not start: {error.strerror or error}") from error
    late, complaints = threading.Event(), []

    def end():
        try:
            os.killpg(child.pid, signal.SIGTERM)
        except ProcessLookupError:
            return
        try:
            child.wait(5)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)

    def watch():
        waited = 0.0
        while child.poll() is None:
            if stop.wait(0.2):
                return end()
            waited += 0.2
            if waited > minutes * 60:
                late.set()
                return end()

    def grumble():
        for line in child.stderr:
            complaints.append(line)
            del complaints[:-20]

    def tell():
        try:
            if words is not None:
                child.stdin.write(words)
            child.stdin.close()
        except (BrokenPipeError, OSError):
            pass

    helpers = [threading.Thread(target=work, daemon=True) for work in (watch, grumble, tell)]
    for helper in helpers:
        helper.start()
    while line := child.stdout.readline(MAX_LINE):
        reader.line(line)
    code = child.wait()
    helpers[1].join(2)
    child.stdout.close()
    child.stderr.close()
    if stop.is_set():
        raise Stopped
    if late.is_set():
        raise Failed(f"No answer after {minutes} minutes")
    if reader.error:
        raise Failed(reader.error)
    if code:
        raise Failed(first_line("".join(complaints)) or f"{command[0]} ended with code {code}")
    if not reader.answer.strip():
        raise Failed(first_line("".join(complaints)) or f"{command[0]} gave no answer")


def ask_api(model, api, words, act, opener=None):
    """One request to an API in Anthropic's or OpenAI's format; the answer, tokens."""
    key = os.environ.get(api["key"], "") if api["key"] else ""
    if api["key"] and not key:
        raise Failed(f"{api['key']} is not set")
    headers = {"Content-Type": "application/json", "User-Agent": "unibench-local"}
    body = {"model": model["model"], "messages": [{"role": "user", "content": words}]}
    if api["format"] == "anthropic":
        url = f"{api['url']}/v1/messages"
        headers |= {"x-api-key": key, "anthropic-version": "2023-06-01"}
        body["max_tokens"] = 16000
    else:
        url = f"{api['url']}/chat/completions"
        if key:
            headers["Authorization"] = f"Bearer {key}"
    act("think", f"Asked {model['name']}")
    request = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method="POST")
    try:
        with (opener or urllib.request.build_opener(NoRedirect)).open(request, timeout=API_TIMEOUT) as response:
            raw = response.read(MAX_LINE + 1)
    except urllib.error.HTTPError as error:
        raise Failed(api_problem(error, api)) from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise Failed(f"The API did not answer: {first_line(getattr(error, 'reason', error))}") from error
    if len(raw) > MAX_LINE:
        raise Failed("The API's answer is too long")
    try:
        answer = json.loads(raw)
        if api["format"] == "anthropic":
            if answer.get("stop_reason") == "refusal":
                raise Failed("The model declined this step")
            text = "".join(block.get("text", "") for block in answer["content"] if block.get("type") == "text")
            usage = answer.get("usage") or {}
            tokens = sum(usage.get(name) or 0 for name in
                         ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
        else:
            text = answer["choices"][0]["message"].get("content") or ""
            tokens = (answer.get("usage") or {}).get("total_tokens") or 0
    except (ValueError, KeyError, IndexError, TypeError, AttributeError) as error:
        raise Failed("The API's answer has another shape than expected") from error
    if not text.strip():
        raise Failed("The model gave no answer")
    act("write", first_line(text))
    return text[:MAX_OUTPUT], tokens


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A key goes to the address the owner gave, and nowhere else."""

    def redirect_request(self, *_):
        return None


def api_problem(error, api):
    if error.code in (401, 403):
        return f"The API refused the key in {api['key'] or 'no variable'}"
    if error.code == 404:
        return "The API does not know this model or address"
    if error.code == 429:
        return "The API says: too many requests, or no credit left"
    try:
        told = json.loads(error.read(65536)).get("error")
        told = told.get("message") if isinstance(told, dict) else told
    except (ValueError, OSError, AttributeError):
        told = ""
    return first_line(f"The API answered {error.code}. {told or ''}")


def perform(model, api, words, folder, write, act, stop, minutes=30):
    """Has `model` do one step. Gives (answer, tokens, cost); raises Failed or Stopped."""
    if model["runner"] == "api":
        answer, tokens = ask_api(model, api, words, act)
        if stop.is_set():
            raise Stopped
        return answer, tokens, None
    reader = Reader(model["runner"], act)
    if model["runner"] == "command":
        parts = shlex.split(model.get("command", ""))
        if not parts:
            raise Failed("No command yet")
        told = any("{prompt}" in part for part in parts)
        command = [part.replace("{model}", model["model"]).replace("{prompt}", words) for part in parts]
        act("think", first_line(f"Started {parts[0]}"))
        run_command(command, None if told else words, folder, reader, stop, minutes)
    else:
        run_command(arguments(model, folder, write), words, folder, reader, stop, minutes)
    return reader.answer.strip(), reader.tokens, reader.cost
