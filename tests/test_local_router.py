"""The owner's scores, the runners and a whole run, with stand-in commands."""

import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

from backend.local import answer, router_view
from backend.router import Router, clean, lead_of, route
from backend.runners import Failed, Reader, Stopped, arguments, ask_api, perform, redact, runner_state
from backend.runs import Runs, words_for

ROOT = Path(__file__).resolve().parents[1]


class Home(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.router = Router(ROOT, self.home / "home")
        self.start = self.router.start

    def settings(self, **changes):
        return {**self.router.settings(), **changes}

    def program(self, name, body):
        path = self.home / name
        path.write_text("#!/usr/bin/env python3\n" + body)
        path.chmod(path.stat().st_mode | stat.S_IEXEC)
        return str(path)


class Scores(Home):
    def test_the_starting_list_is_public_and_known(self):
        names = {model["name"] for model in json.loads((ROOT / "data/independent/models.json").read_text())["models"]}
        for model in self.start["models"]:
            self.assertIn(model["name"], names)
        self.assertNotIn("Ada", json.dumps(self.start))
        kinds = {kind["id"] for kind in self.start["kinds"]}
        for task in self.start["tasks"]:
            steps = [step["id"] for step in task["steps"]]
            agents = {agent["id"] for agent in task["agents"]} | {"you"}
            for place, step in enumerate(task["steps"]):
                self.assertIn(step["agent"], agents)
                self.assertTrue(set(step["after"]) <= set(steps[:place]))
                if step["agent"] != "you":
                    self.assertIn(step["kind"], kinds)

    def test_the_owners_score_outranks_the_public_one(self):
        self.assertEqual(self.router.route("build")["source"], "public")
        settings = self.settings(scores={"glm-5-4": {"build": 61}, "gpt-6-2-sol": {"build": 60}})
        self.router.save(settings, "2026-12-30T00:00:00+00:00")
        ranked = self.router.route("build")
        self.assertEqual(ranked["source"], "yours")
        # Only the owner's numbers count now, never a mix with the public ones.
        self.assertEqual([one["id"] for one in ranked["models"]], ["glm-5-4", "gpt-6-2-sol"])

    def test_nobody_has_a_score_then_the_lead_gets_it(self):
        settings = clean(self.settings(lead="kimi-k3-1-pro"), self.start)
        ranked = route(settings, "write", self.start, self.router.public)
        self.assertEqual((ranked["source"], ranked["models"][0]["id"]), ("lead", "kimi-k3-1-pro"))
        plain = clean(self.settings(), self.start)
        best = max(self.router.public.values(), key=lambda one: one.get("plan", 0))["plan"]
        self.assertEqual(self.router.public[lead_of(plain, self.start, self.router.public)]["plan"], best)

    def test_value_takes_the_cheapest_that_is_good_enough(self):
        scores = {"claude-fable-5-2": {"build": 95}, "claude-sonnet-5-6": {"build": 92}, "claude-opus-5-6": {"build": 80}}
        best = clean(self.settings(scores=scores), self.start)
        value = clean(self.settings(scores=scores, rule={"mode": "value", "within": 5}), self.start)
        first = lambda settings: route(settings, "build", self.start, {})["models"][0]["id"]
        self.assertEqual((first(best), first(value)), ("claude-fable-5-2", "claude-sonnet-5-6"))

    def test_a_model_that_is_off_or_missing_is_passed_over(self):
        settings = self.settings(scores={"glm-5-4": {"build": 90}, "gpt-6-2-sol": {"build": 60}})
        settings["models"] = [{**model, "on": model["id"] != "glm-5-4"} for model in settings["models"]]
        settings = clean(settings, self.start)
        self.assertEqual([one["id"] for one in route(settings, "build", self.start, {})["models"]], ["gpt-6-2-sol"])
        nobody = route(settings, "build", self.start, {}, ready=lambda model: False)
        self.assertEqual(nobody["models"], [])

    def test_bad_settings_are_refused_in_plain_words(self):
        first = self.settings()["models"][0]
        bad = [
            {"scores": {first["id"]: {"build": 101}}},
            {"scores": {first["id"]: {"build": True}}},
            {"scores": {first["id"]: {"dance": 5}}},
            {"models": []},
            {"models": [first, first]},
            {"models": [{**first, "runner": "shell"}]},
            {"models": [{**first, "model": "x; rm -rf"}]},
            {"models": [{**first, "api": {"url": "http://example.com", "format": "openai", "key": "A_KEY"}}]},
            {"models": [{**first, "api": {"url": "https://example.com", "format": "openai", "key": "sk-live-123"}}]},
            {"rule": {"mode": "cheap"}},
            {"password": "x"},
        ]
        for changes in bad:
            with self.subTest(changes=str(changes)[:60]), self.assertRaises(ValueError):
                clean(self.settings(**changes), self.start)

    def test_a_key_never_leaves_this_computer(self):
        with mock.patch.dict(os.environ, {"MOONSHOT_API_KEY": "sk-very-secret-value"}):
            told = json.dumps(router_view(self.router))
            self.assertIn('"MOONSHOT_API_KEY": true', told)
            self.assertNotIn("sk-very-secret-value", told)
            self.assertEqual(redact("key sk-very-secret-value!"), "key [MOONSHOT_API_KEY]!")


class SameAsThePage(Home):
    def test_the_page_and_the_computer_route_alike(self):
        """tests/router.test.ts reads the same cases."""
        for case in json.loads((ROOT / "tests/fixtures/router-cases.json").read_text()):
            settings = self.settings(**{key: case[key] for key in ("scores", "rule", "lead") if key in case})
            for model in settings["models"]:
                model["on"] = model["id"] not in case.get("off", [])
            ranked = route(clean(settings, self.start), case["kind"], self.start, self.router.public, self.router.errors)
            with self.subTest(case=case["name"]):
                self.assertEqual((ranked["source"], ranked["why"], [one["id"] for one in ranked["models"]][:len(case["order"])]),
                                 (case["source"], case["why"], case["order"]))


class Runners(Home):
    def test_claude_code_and_codex_keep_their_own_checks(self):
        claude = {"runner": "claude", "model": "claude-opus-5-6", "extra": "--max-budget-usd 1"}
        codex = {"runner": "codex", "model": ""}
        for write in (False, True):
            for model in (claude, codex):
                line = arguments(model, self.home, write)
                self.assertNotRegex(" ".join(line), r"bypass|dangerously|danger-full-access|yolo")
        self.assertIn("dontAsk", arguments(claude, self.home, False))
        self.assertEqual(arguments(claude, self.home, True)[-2:], ["--max-budget-usd", "1"])
        self.assertIn("read-only", arguments(codex, self.home, False))
        self.assertIn("workspace-write", arguments(codex, self.home, True))

    def test_no_option_switches_the_checks_off(self):
        start = self.start["models"][0]
        for extra in ("--dangerously-skip-permissions", "--permission-mode bypassPermissions", "--sandbox danger-full-access",
                      "--dangerously-bypass-approvals-and-sandbox", "--YOLO"):
            with self.subTest(extra=extra), self.assertRaisesRegex(ValueError, "permission checks"):
                clean(self.settings(models=[{**start, "extra": extra}]), self.start)
        kept = clean(self.settings(models=[{**start, "extra": "--max-budget-usd 2"}]), self.start)
        self.assertEqual(kept["models"][0]["extra"], "--max-budget-usd 2")

    def test_claude_codes_stream(self):
        acts = []
        reader = Reader("claude", lambda kind, text: acts.append((kind, text)))
        use = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": "a.txt"}}]}}
        say = {"type": "assistant", "message": {"content": [{"type": "text", "text": "Open from nine.\nMore"}]}}
        end = {"type": "result", "subtype": "success", "is_error": False, "result": "Open from nine.",
               "total_cost_usd": 0.004, "usage": {"input_tokens": 10, "output_tokens": 5, "cache_read_input_tokens": 100}}
        wrong = {"type": "user", "message": {"content": [{"type": "tool_result", "is_error": True, "content": "No such file"}]}}
        for event in ({"type": "system"}, use, wrong, say, end):
            reader.line(json.dumps(event) + "\n")
        reader.line("not json\n")
        self.assertEqual(acts, [("read", "Read a.txt"), ("fail", "That did not work"), ("write", "Open from nine.")])
        self.assertEqual((reader.answer, reader.tokens, reader.cost), ("Open from nine.", 115, 0.004))
        reader.line(json.dumps({"type": "result", "subtype": "error_max_turns", "is_error": True}))
        self.assertEqual(reader.error, "error_max_turns")

    def test_codexs_stream(self):
        acts = []
        reader = Reader("codex", lambda kind, text: acts.append((kind, text)))
        items = [
            {"type": "reasoning", "text": "Looking"},
            {"type": "command_execution", "command": "ls", "status": "completed"},
            {"type": "command_execution", "command": "npm test", "exit_code": 1, "status": "failed"},
            {"type": "file_change", "changes": [{"path": "a.py", "kind": "update"}], "status": "completed"},
            {"type": "web_search", "query": "prices"},
            {"type": "agent_message", "text": "Done."},
        ]
        for item in items:
            reader.line(json.dumps({"type": "item.started", "item": item}))
            reader.line(json.dumps({"type": "item.completed", "item": item}))
        reader.line(json.dumps({"type": "turn.completed", "usage": {"input_tokens": 7, "cached_input_tokens": 3, "output_tokens": 2}}))
        self.assertEqual([kind for kind, _ in acts], ["think", "run", "fail", "write", "search", "write"])
        self.assertEqual((reader.answer, reader.tokens), ("Done.", 9))
        reader.line(json.dumps({"type": "turn.failed", "error": {"message": "No credit"}}))
        self.assertEqual(reader.error, "No credit")

    def test_any_command_gets_the_words(self):
        echo = self.program("echo.py", "import sys\nprint('heard', sys.stdin.read().strip())\n")
        told = self.program("told.py", "import sys\nprint(sys.argv[1:])\n")
        stop = threading.Event()
        run = lambda command, words: perform({"runner": "command", "model": "m1", "command": command, "name": "x"},
                                             None, words, self.home, False, lambda *_: None, stop)[0]
        self.assertEqual(run(echo, "hello"), "heard hello")
        # Never through a shell: the words stay one argument whatever is in them.
        self.assertEqual(run(told + " --model {model} {prompt}", "a; touch b $(id)"), str(["--model", "m1", "a; touch b $(id)"]))
        self.assertFalse((self.home / "b").exists())
        broken = self.program("broken.py", "import sys\nsys.stderr.write('no login\\n')\nsys.exit(3)\n")
        with self.assertRaisesRegex(Failed, "no login"):
            run(broken, "x")

    def test_a_command_that_is_stopped_ends_with_its_children(self):
        slow = self.program("slow.py", "import time\nprint('on it', flush=True)\ntime.sleep(60)\n")
        stop, began = threading.Event(), time.monotonic()
        threading.Timer(0.5, stop.set).start()
        with self.assertRaises(Stopped):
            perform({"runner": "command", "model": "", "command": slow, "name": "x"}, None, "x", self.home, False, lambda *_: None, stop)
        self.assertLess(time.monotonic() - began, 10)

    def test_what_is_missing_is_said(self):
        with mock.patch("backend.runners.shutil.which", return_value=None), mock.patch.dict(os.environ, {}, clear=True):
            say = lambda model, api=None: runner_state(model, api)["why"]
            self.assertIn("not installed", say({"runner": "claude"}))
            self.assertIn("not on this computer", say({"runner": "command", "command": "gemini -p {prompt}"}))
            api = {"url": "https://x.example", "format": "openai", "key": "X_KEY"}
            self.assertIn("exact name", say({"runner": "api", "model": ""}, api))
            self.assertIn("X_KEY is not set", say({"runner": "api", "model": "m"}, api))


class Api(Home):
    def serve(self, status, body):
        heard = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                heard.append((self.path, dict(self.headers), json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
                sent = json.dumps(body).encode()
                self.send_response(status)
                if status == 302:
                    self.send_header("Location", "https://elsewhere.example/")
                self.send_header("Content-Length", str(len(sent)))
                self.end_headers()
                self.wfile.write(sent)

            def log_message(self, *_):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_port}", heard

    def ask(self, status, body, form):
        url, heard = self.serve(status, body)
        api = {"url": url, "format": form, "key": "A_TEST_KEY"}
        with mock.patch.dict(os.environ, {"A_TEST_KEY": "secret-for-test", "no_proxy": "127.0.0.1"}):
            return ask_api({"name": "M", "model": "m-1"}, api, "Hi", lambda *_: None), heard

    def test_both_formats(self):
        (text, tokens), heard = self.ask(200, {"content": [{"type": "text", "text": "Hello"}], "stop_reason": "end_turn",
                                               "usage": {"input_tokens": 3, "output_tokens": 2}}, "anthropic")
        path, headers, body = heard[0]
        self.assertEqual((text, tokens, path, headers["X-Api-Key"]), ("Hello", 5, "/v1/messages", "secret-for-test"))
        self.assertEqual(headers["Anthropic-Version"], "2023-06-01")
        self.assertEqual(body["messages"], [{"role": "user", "content": "Hi"}])
        (text, tokens), heard = self.ask(200, {"choices": [{"message": {"content": "Hello"}}], "usage": {"total_tokens": 9}}, "openai")
        self.assertEqual((text, tokens, heard[0][0]), ("Hello", 9, "/chat/completions"))
        self.assertEqual(heard[0][1]["Authorization"], "Bearer secret-for-test")

    def test_problems_in_plain_words(self):
        for status, body, form, said in (
            (401, {}, "openai", "refused the key in A_TEST_KEY"),
            (404, {}, "openai", "does not know this model"),
            (429, {}, "anthropic", "too many requests"),
            (400, {"error": {"message": "max_tokens is too large"}}, "openai", "max_tokens is too large"),
            (302, {}, "openai", "answered 302"),
            (200, {"content": [], "stop_reason": "refusal"}, "anthropic", "declined"),
            (200, {"hello": 1}, "openai", "another shape"),
        ):
            with self.subTest(status=status, said=said), self.assertRaisesRegex(Failed, said):
                self.ask(status, body, form)


class Job(Home):
    def runs(self, perform, ready=lambda model, api: {"ready": True, "why": ""}):
        runs = Runs(self.router, perform=perform, state=ready)
        self.addCleanup(runs.close)
        return runs

    def until(self, runs, run_id, *states):
        for _ in range(400):
            run = runs.get(run_id)
            if run["status"] in states:
                return run
            time.sleep(0.02)
        self.fail(f"never {states}: {run['status']}")

    def test_a_whole_job_waits_for_the_owner(self):
        heard = {}

        def done(model, api, words, folder, write, act, stop, minutes=30):
            title = words.split("Your step: ")[1].split(".")[0]
            heard[title] = words
            act("read", "a.txt")
            return f"<{title}>", 10, 0.01

        runs = self.runs(done)
        run = runs.start({"task": "report", "goal": "Compare two models"})
        with self.assertRaises(RuntimeError):
            runs.start({"task": "fix", "goal": "x"})
        run = self.until(runs, run["id"], "waiting")
        self.assertEqual([step["status"] for step in run["steps"]][-2:], ["waiting", "queued"])
        self.assertEqual(answer(runs, f"/api/runs/{run['id']}", {"action": "approve"})[0], 200)
        run = self.until(runs, run["id"], "done")
        self.assertTrue(all(step["status"] == "done" for step in run["steps"]))
        # Each step is handed what came before it, also past the owner's own step.
        self.assertIn("<Find the facts>", heard["Write the page"])
        self.assertIn("<Work out the numbers>", heard["Write the page"])
        self.assertIn("<Correct the page>", heard["Hand it over"])
        self.assertNotIn("<Plan the work>", heard["Hand it over"])
        self.assertEqual(run["steps"][0]["acts"][0]["kind"], "read")
        self.assertEqual(runs.listing()[0]["done"], 8)
        self.assertEqual(json.loads((self.router.home / "runs" / f"{run['id']}.json").read_text())["status"], "done")

    def test_the_next_best_model_takes_over(self):
        self.router.save(self.settings(scores={"glm-5-4": {"build": 90}, "gpt-6-2-sol": {"build": 60}}), "2026-12-30T00:00:00+00:00")
        used = []

        def sometimes(model, *_, **__):
            used.append(model["id"])
            if model["id"] == "glm-5-4":
                raise Failed("No credit")
            return "ok", 1, None

        runs = self.runs(sometimes)
        run = self.until(runs, runs.start({"kind": "build", "goal": "x"})["id"], "done", "failed")
        step = run["steps"][0]
        self.assertEqual((run["status"], used, step["model"]), ("done", ["glm-5-4", "gpt-6-2-sol"], "gpt-6-2-sol"))
        self.assertEqual([(one["model"], one["why"]) for one in step["tries"]], [("glm-5-4", "No credit")])
        # The page's time lanes show when the next model took over.
        self.assertLessEqual(step["began"], step["tries"][0]["at"])
        self.assertLessEqual(step["tries"][0]["at"], step["ended"])

    def test_the_team_is_made_of_those_that_can_run_here(self):
        """Claude Code and Codex are here, the APIs have no key."""
        ready = lambda model, api: {"ready": model["runner"] in ("claude", "codex"), "why": "No key"}
        runs = self.runs(lambda *_, **__: ("ok", 1, None), ready)
        run = runs.start({"task": "report", "goal": "x", "approve": True})
        by_id = {step["id"]: step for step in run["steps"]}
        maker = {model["id"]: model["maker"] for model in self.start["models"]}
        self.assertEqual({maker[step["model"]] for step in run["steps"] if step["model"]}, {"Anthropic", "OpenAI"})
        # Still nobody checks their own work.
        self.assertEqual(by_id["check"]["route"]["why"], "eyes")
        self.assertNotEqual(maker[by_id["check"]["model"]], maker[by_id["draft"]["model"]])
        # It would have been Google's, and the run says why it is not.
        self.assertEqual(by_id["numbers"]["skipped"][0], {"model": "gemini-4-neon", "why": "No key"})
        self.until(runs, run["id"], "done")

    def test_the_rule_is_set_from_a_terminal(self):
        with mock.patch.dict(os.environ, {"UNIBENCH_HOME": str(self.router.home)}):
            told = subprocess.run([sys.executable, str(ROOT / "unibench"), "rule", "value", "--within", "9"], capture_output=True, text=True)
            self.assertIn("at most 9 points", told.stdout + told.stderr)
            told = subprocess.run([sys.executable, str(ROOT / "unibench"), "scores"], capture_output=True, text=True)
        self.assertIn("cheapest good one", told.stdout + told.stderr)
        self.assertEqual(self.router.settings()["rule"], {"mode": "value", "within": 9})

    def test_nobody_can_do_it(self):
        def never(*_, **__):
            raise Failed("No credit")

        runs = self.runs(never)
        run = self.until(runs, runs.start({"task": "fix", "goal": "x"})["id"], "done", "failed")
        self.assertEqual((run["status"], run["error"]), ("failed", "Read the report: No credit"))
        with self.assertRaisesRegex(ValueError, "No model on your list can run"):
            self.runs(never, lambda *_: {"ready": False, "why": "no"}).start({"task": "fix", "goal": "x"})

    def test_it_stops_when_told(self):
        def slow(model, api, words, folder, write, act, stop, minutes=30):
            stop.wait(20)
            raise Stopped

        runs = self.runs(slow)
        run = runs.start({"task": "build", "goal": "x"})
        while runs.get(run["id"])["steps"][0]["status"] == "queued":
            time.sleep(0.02)
        runs.tell(run["id"], "stop")
        run = self.until(runs, run["id"], "stopped")
        self.assertEqual(run["steps"][0]["status"], "stopped")

    def test_what_may_not_start(self):
        runs = self.runs(lambda *_, **__: ("ok", 1, None))
        for data in ({}, {"goal": " ", "task": "fix"}, {"goal": "x", "task": "dance"}, {"goal": "x", "kind": "dance"},
                     {"goal": "x", "task": "fix", "folder": "relative/one"}, {"goal": "x", "task": "fix", "folder": "/no/such/place"},
                     {"goal": "x", "task": "fix", "command": "rm"}):
            with self.subTest(data=data):
                self.assertEqual(answer(runs, "/api/runs", data)[0], 400)
        self.assertEqual(answer(runs, "/api/runs/../../etc")[0], 404)

    def test_a_long_text_is_cut_and_says_so(self):
        steps = [{"id": "a", "title": "A", "agent": "x", "after": [], "output": "y" * 30000},
                 {"id": "b", "title": "B", "agent": "x", "after": ["a"], "do": "Go."}]
        words = words_for(steps[1], steps, "goal", [])
        self.assertIn("[cut here", words)
        self.assertLess(len(words), 25000)


if __name__ == "__main__":
    unittest.main()
