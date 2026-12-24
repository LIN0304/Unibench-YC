"""The scheduled availability workflow, read with a small stdlib structural parser (SPEC §7.6).

PyYAML is not a dependency, so this reads the subset the workflow uses: block mappings and lists by
indentation, flow mappings and lists on one line, quoted scalars and folded (>) blocks.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# The workflow is kept in ci/ until the owner installs it as .github/workflows/api-availability.yml
# (see ci/README.md); once installed, the copy GitHub runs is the one checked, and the two must match.
SHIPPED = ROOT / "ci/api-availability.yml"
INSTALLED = ROOT / ".github/workflows/api-availability.yml"
WORKFLOW = INSTALLED if INSTALLED.is_file() else SHIPPED


def scalar(text):
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'":
        return text[1:-1]
    if text in ("true", "false"):
        return text == "true"
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    return text


def split_flow(text):
    parts, depth, quote, current = [], 0, None, ""
    for char in text:
        if quote:
            current += char
            if char == quote:
                quote = None
            continue
        if char in "\"'":
            quote = char
        elif char in "[{":
            depth += 1
        elif char in "]}":
            depth -= 1
        elif char == "," and depth == 0:
            parts.append(current)
            current = ""
            continue
        current += char
    if current.strip():
        parts.append(current)
    return parts


def flow(text):
    text = text.strip()
    if text.startswith("{"):
        result = {}
        for part in split_flow(text[1:-1]):
            key, _, value = part.partition(":")
            result[key.strip()] = flow(value)
        return result
    if text.startswith("["):
        return [flow(part) for part in split_flow(text[1:-1])]
    return scalar(text)


def strip_comment(line):
    quote = None
    for index, char in enumerate(line):
        if quote:
            if char == quote:
                quote = None
        elif char in "\"'":
            quote = char
        elif char == "#" and (index == 0 or line[index - 1] in " \t"):
            return line[:index].rstrip()
    return line.rstrip()


def parse(text):
    lines = [(len(raw) - len(raw.lstrip(" ")), strip_comment(raw).strip()) for raw in text.splitlines()]
    lines = [(indent, content) for indent, content in lines if content]
    position = 0

    def block(indent):
        nonlocal position
        if position < len(lines) and lines[position][1].startswith("- "):
            items = []
            while position < len(lines) and lines[position][0] == indent and lines[position][1].startswith("- "):
                content = lines[position][1][2:]
                position += 1
                if re.match(r"^[\w./-]+:( |$)", content):
                    # A mapping that starts on the dash line; the rest sits two columns deeper.
                    lines.insert(position, (indent + 2, content))
                    items.append(block(indent + 2))
                else:
                    items.append(flow(content))
            return items
        mapping = {}
        while position < len(lines) and lines[position][0] == indent and not lines[position][1].startswith("- "):
            key, _, rest = lines[position][1].partition(":")
            position += 1
            rest = rest.strip()
            if rest in (">", "|", ">-", "|-"):
                parts = []
                while position < len(lines) and lines[position][0] > indent:
                    parts.append(lines[position][1])
                    position += 1
                mapping[key.strip()] = (" " if rest.startswith(">") else "\n").join(parts)
            elif rest:
                mapping[key.strip()] = flow(rest)
            elif position < len(lines) and lines[position][0] > indent:
                mapping[key.strip()] = block(lines[position][0])
            else:
                mapping[key.strip()] = None
        return mapping

    return block(0)


class WorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = WORKFLOW.read_text()
        cls.doc = parse(cls.text)
        cls.steps = cls.doc["jobs"]["check"]["steps"]

    def test_the_installed_workflow_matches_the_shipped_copy(self):
        if INSTALLED.is_file():
            self.assertEqual(INSTALLED.read_text(), SHIPPED.read_text())

    def test_schedule_and_dispatch_inputs(self):
        self.assertEqual(self.doc["on"]["schedule"], [{"cron": "23 */6 * * *"}])
        inputs = self.doc["on"]["workflow_dispatch"]["inputs"]
        self.assertEqual(set(inputs), {"dry_run", "allow_mass_change", "allow_reversal"})
        self.assertEqual(inputs["dry_run"]["type"], "boolean")

    def test_permissions_are_exactly_contents_and_issues_write(self):
        self.assertEqual(self.doc["permissions"], {"contents": "write", "issues": "write"})

    def test_concurrency_never_cancels_a_running_check(self):
        self.assertEqual(self.doc["concurrency"], {"group": "api-availability", "cancel-in-progress": False})

    def test_every_action_is_pinned_to_a_full_commit_sha(self):
        uses = [step["uses"] for step in self.steps if "uses" in step]
        self.assertGreaterEqual(len(uses), 5)
        for reference in uses:
            with self.subTest(uses=reference):
                self.assertRegex(reference, r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$")

    def test_no_secret_reaches_a_run_line(self):
        for step in self.steps:
            if "run" in step:
                self.assertNotIn("secrets.", str(step["run"]))
                self.assertNotIn("${{", str(step["run"]), "inputs travel through env, never into the shell text")
        self.assertNotIn("secrets.", self.text)

    def test_pending_state_is_restored_and_always_saved(self):
        restore = next(s for s in self.steps if s.get("uses", "").startswith("actions/cache/restore@"))
        save = next(s for s in self.steps if s.get("uses", "").startswith("actions/cache/save@"))
        self.assertEqual(restore["with"]["path"], ".availability-state")
        self.assertEqual(restore["with"]["restore-keys"], "availability-state-")
        self.assertEqual(save["with"]["path"], ".availability-state")
        self.assertEqual(save["if"], "always()")
        self.assertLess(self.steps.index(restore), self.steps.index(save))

    def test_check_then_tests_then_invariants_then_commit(self):
        names = [step.get("name", step.get("uses", "")) for step in self.steps]
        order = ["Check provider docs", "Parser and state tests", "Invariants", "Commit confirmed transitions and the daily heartbeat"]
        self.assertEqual([n for n in names if n in order], order)
        check = self.steps[names.index("Check provider docs")]
        self.assertIn("--run", check["run"])
        self.assertIn("$DRY_RUN", check["run"])
        commit = self.steps[names.index("Commit confirmed transitions and the daily heartbeat")]
        self.assertEqual(commit["if"], "${{ !inputs.dry_run }}")
        self.assertEqual(commit["run"], "scripts/availability-commit.sh")

    def test_run_artifact_is_kept_thirty_days(self):
        upload = next(s for s in self.steps if s.get("uses", "").startswith("actions/upload-artifact@"))
        self.assertEqual(upload["with"]["retention-days"], 30)
        self.assertEqual(upload["with"]["path"], ".availability-state/run/")

    def test_parser_reads_flow_and_block_forms(self):
        self.assertEqual(parse("a: { b: 1, c: [x, 'y'] }\nd:\n  - e: 2\n    f: >\n      g h\n"),
                         {"a": {"b": 1, "c": ["x", "y"]}, "d": [{"e": 2, "f": "g h"}]})


if __name__ == "__main__":
    unittest.main()
