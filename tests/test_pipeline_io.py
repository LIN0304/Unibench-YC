"""Negative-path checks for local evidence reads and artifact publication."""

from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import pipeline_io


class PipelineIOTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)

    def test_input_size_is_enforced_while_reading(self):
        source = self.root / "source.txt"
        source.write_bytes(b"12345")
        self.assertEqual(pipeline_io.read_bounded(source, 5), b"12345")
        with self.assertRaisesRegex(ValueError, "bounded input"):
            pipeline_io.read_bounded(source, 4)

    def test_success_replaces_complete_artifact_and_removes_temporary_file(self):
        target = self.root / "data" / "output.json"
        pipeline_io.write_atomic(target, b"old")
        pipeline_io.write_atomic(target, b"new-complete")
        self.assertEqual(target.read_bytes(), b"new-complete")
        self.assertEqual(list(target.parent.iterdir()), [target])

    def test_failed_publication_preserves_previous_artifact(self):
        target = self.root / "output.json"
        target.write_bytes(b"previous verified artifact")
        with mock.patch.object(pipeline_io.os, "replace", side_effect=OSError("disk error")):
            with self.assertRaisesRegex(OSError, "disk error"):
                pipeline_io.write_atomic(target, b"new artifact")
        self.assertEqual(target.read_bytes(), b"previous verified artifact")
        self.assertEqual(list(self.root.iterdir()), [target])


if __name__ == "__main__":
    unittest.main()
