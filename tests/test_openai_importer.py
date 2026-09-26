"""OpenAI importer checks preserve evidence and reject invalid generated data."""

import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))


def load_importer():
    spec = importlib.util.spec_from_file_location("openai_importer_test", ROOT / "scripts/import-openai-scores.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class OpenAIImporterTests(unittest.TestCase):
    def setUp(self):
        self.importer = load_importer()
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.target = Path(self.directory.name) / "openai.json"
        self.expected = (ROOT / "data/scores/openai.json").read_bytes()

    def invoke(self, args, target=None):
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            result = self.importer.main(args, output_path=target or self.target)
        return result, stderr.getvalue()

    def test_check_is_read_only_for_identical_artifact(self):
        self.target.write_bytes(self.expected)
        os.utime(self.target, ns=(1_000_000_000, 1_000_000_000))
        status, error = self.invoke(["--check"])
        self.assertEqual(status, 0, error)
        self.assertEqual(self.target.stat().st_mtime_ns, 1_000_000_000)
        self.assertEqual(self.target.read_bytes(), self.expected)

    def test_check_rejects_changed_line_endings_without_rewriting(self):
        changed = self.expected.replace(b"\n", b"\r\n")
        self.target.write_bytes(changed)
        status, error = self.invoke(["--check"])
        self.assertEqual(status, 1)
        self.assertIn("does not match", error)
        self.assertEqual(self.target.read_bytes(), changed)

    def test_check_missing_artifact_does_not_create_directories(self):
        target = self.target.parent / "missing" / "artifact.json"
        status, error = self.invoke(["--check"], target)
        self.assertEqual(status, 1)
        self.assertIn("missing", error)
        self.assertFalse(target.parent.exists())

    def test_rebuild_is_byte_identical(self):
        status, error = self.invoke([])
        self.assertEqual(status, 0, error)
        self.assertEqual(self.target.read_bytes(), self.expected)

    def test_nonfinite_and_boolean_values_cannot_overwrite_existing_artifact(self):
        for value in [float("inf"), float("nan"), True]:
            with self.subTest(value=value):
                self.target.write_bytes(b"preserved")
                changed = json.loads(self.expected)
                changed["observations"][0]["value"] = value
                with mock.patch.object(self.importer, "build", return_value=changed):
                    status, error = self.invoke([])
                self.assertEqual(status, 1)
                self.assertIn("finite number", error)
                self.assertEqual(self.target.read_bytes(), b"preserved")

    def test_invalid_calendar_date_is_rejected_before_write(self):
        changed = json.loads(self.expected)
        changed["sources"][0]["publishedAt"] = "2026-02-30"
        self.target.write_bytes(b"preserved")
        with mock.patch.object(self.importer, "build", return_value=changed):
            status, _ = self.invoke([])
        self.assertEqual(status, 1)
        self.assertEqual(self.target.read_bytes(), b"preserved")

    def test_abbreviated_flags_are_rejected_without_building(self):
        with mock.patch.object(self.importer, "build") as build:
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                self.importer.main(["--chec"], output_path=self.target)
            build.assert_not_called()
        self.assertFalse(self.target.exists())


if __name__ == "__main__":
    unittest.main()
