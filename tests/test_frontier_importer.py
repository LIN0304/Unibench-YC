"""Regression checks for the frontier importer command and output transaction."""

import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/import-frontier-scores.py"
ARTIFACT = ROOT / "data/scores/frontier.json"


def load_importer():
    spec = importlib.util.spec_from_file_location("frontier_importer_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FrontierImporterTests(unittest.TestCase):
    def setUp(self):
        self.importer = load_importer()
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.target = Path(self.directory.name) / "frontier.json"
        self.expected = ARTIFACT.read_bytes()

    def invoke(self, args, target=None):
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = self.importer.main(args, output_path=target or self.target)
        return result, stdout.getvalue(), stderr.getvalue()

    def preserve_marker(self, content):
        self.target.write_bytes(content)
        # A fixed old timestamp detects rewriting even if the bytes remain equal.
        os.utime(self.target, ns=(1_000_000_000, 1_000_000_000))
        return self.target.stat().st_mtime_ns

    def assert_unchanged(self, content, timestamp):
        self.assertEqual(self.target.read_bytes(), content)
        self.assertEqual(self.target.stat().st_mtime_ns, timestamp)

    def test_check_accepts_matching_artifact_without_rewriting(self):
        timestamp = self.preserve_marker(self.expected)
        result, output, error = self.invoke(["--check"])
        self.assertEqual(result, 0, error)
        self.assertEqual(json.loads(output)["mode"], "checked")
        self.assert_unchanged(self.expected, timestamp)

    def test_check_rejects_value_drift_without_rewriting(self):
        changed = json.loads(self.expected)
        observation = next(o for o in changed["observations"] if o["value"] is not None)
        observation["value"] += 0.01
        content = (json.dumps(changed, ensure_ascii=False, indent=2) + "\n").encode()
        timestamp = self.preserve_marker(content)
        result, output, error = self.invoke(["--check"])
        self.assertEqual(result, 1)
        self.assertEqual(output, "")
        self.assertIn("differs from deterministic reconstruction", error)
        self.assert_unchanged(content, timestamp)

    def test_check_requires_exact_serialization_without_rewriting(self):
        content = self.expected.rstrip(b"\n")
        timestamp = self.preserve_marker(content)
        result, _, error = self.invoke(["--check"])
        self.assertEqual(result, 1)
        self.assertIn("differs from deterministic reconstruction", error)
        self.assert_unchanged(content, timestamp)

    def test_check_missing_artifact_does_not_create_output_directory(self):
        target = self.target.parent / "not-created" / "frontier.json"
        result, _, error = self.invoke(["--check"], target)
        self.assertEqual(result, 1)
        self.assertIn("Score artifact is missing", error)
        self.assertFalse(target.parent.exists())

    def test_unknown_argument_is_rejected_before_building(self):
        timestamp = self.preserve_marker(b"existing artifact\n")
        for argument in ("--chek", "--chec"):
            with self.subTest(argument=argument):
                with mock.patch.object(self.importer, "build_payload") as build:
                    with self.assertRaises(SystemExit) as raised:
                        self.invoke([argument])
                self.assertEqual(raised.exception.code, 2)
                build.assert_not_called()
        self.assert_unchanged(b"existing artifact\n", timestamp)

    def test_invalid_generated_date_cannot_overwrite_artifact(self):
        timestamp = self.preserve_marker(b"existing artifact\n")
        original = self.importer.import_supplemental

        def introduce_invalid_date():
            original()
            observation = next(iter(self.importer.observations.values()))
            observation["date"] = "1900-01-01"

        with mock.patch.object(
            self.importer, "import_supplemental", side_effect=introduce_invalid_date
        ):
            result, output, error = self.invoke([])
        self.assertEqual(result, 1)
        self.assertEqual(output, "")
        self.assertIn("Publication date mismatch", error)
        self.assert_unchanged(b"existing artifact\n", timestamp)

    def test_normal_rebuild_reproduces_all_preserved_artifact_bytes(self):
        result, output, error = self.invoke([])
        self.assertEqual(result, 0, error)
        self.assertEqual(json.loads(output)["mode"], "rebuilt")
        self.assertEqual(self.target.read_bytes(), self.expected)

    def test_invalid_matching_calendar_dates_are_rejected(self):
        payload = json.loads(self.expected)
        source = payload["sources"][0]
        source["publishedAt"] = "2026-02-30"
        for observation in payload["observations"]:
            if observation["sourceId"] == source["id"]:
                observation["date"] = "2026-02-30"
        with self.assertRaisesRegex(ValueError, "Invalid calendar date"):
            self.importer.validate_payload(payload)

    def test_failed_atomic_replace_preserves_previous_artifact(self):
        timestamp = self.preserve_marker(b"existing artifact\n")
        with mock.patch("pipeline_io.os.replace", side_effect=OSError("simulated replace failure")):
            result, _, error = self.invoke([])
        self.assertEqual(result, 1)
        self.assertIn("simulated replace failure", error)
        self.assert_unchanged(b"existing artifact\n", timestamp)
        self.assertEqual(list(self.target.parent.iterdir()), [self.target])

    def test_real_cli_check_and_unknown_argument_preserve_repository_artifact(self):
        before = ARTIFACT.stat().st_mtime_ns
        checked = subprocess.run(
            [sys.executable, str(SCRIPT), "--check"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(checked.returncode, 0, checked.stderr)
        self.assertEqual(json.loads(checked.stdout)["mode"], "checked")
        rejected = subprocess.run(
            [sys.executable, str(SCRIPT), "--unknown-argument"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(rejected.returncode, 2)
        self.assertIn("unrecognized arguments", rejected.stderr)
        self.assertEqual(ARTIFACT.read_bytes(), self.expected)
        self.assertEqual(ARTIFACT.stat().st_mtime_ns, before)


if __name__ == "__main__":
    unittest.main()
