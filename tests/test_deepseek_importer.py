"""Checks that current source imports cannot silently merge distinct protocols."""

import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("deepseek_importer", ROOT / "scripts/import-deepseek-v41-scores.py")
importer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(importer)


class DeepSeekImporterTests(unittest.TestCase):
    def setUp(self):
        self.data = importer.build_payload()

    def test_entire_card_includes_every_original_numeric_and_missing_cell(self):
        self.assertEqual(len(self.data["observations"]), 210)
        self.assertEqual(sum(o["value"] is None for o in self.data["observations"]), 31)
        coordinates = {(o["sourceTable"], o["sourceRow"], o["sourceColumn"]) for o in self.data["observations"]}
        self.assertEqual(len(coordinates), 209)
        self.assertEqual(len([c for c in coordinates if c[0] == "instruct"]), 133)
        self.assertEqual(len([c for c in coordinates if c[0] == "base"]), 60)
        self.assertEqual(len([c for c in coordinates if c[0] == "scaffolds"]), 16)

    def test_hle_paired_cell_keeps_full_and_text_only_on_distinct_protocols(self):
        hle = [o for o in self.data["observations"] if o["modelId"] == importer.MODEL and o["reportedBenchmarkLabel"] == "HLE (Pass@1)"]
        self.assertEqual(len(hle), 2)
        self.assertEqual({o["value"] for o in hle}, {36.8, 39.1})
        self.assertEqual({o["reportedCell"] for o in hle}, {"36.8 (39.1†)"})
        self.assertEqual(len({o["benchmarkId"] for o in hle}), 2)
        text_only = next(o for o in hle if o["value"] == 39.1)
        self.assertIn("text-only", text_only["benchmarkId"])
        self.assertTrue(text_only["displayValue"].endswith("†"))

    def test_all_eight_harnesses_preserve_sampling_and_network_conditions(self):
        scaffold_rows = [o for o in self.data["observations"] if o["sourceTable"] == "scaffolds"]
        self.assertEqual(len({o["modelId"] for o in scaffold_rows}), 8)
        self.assertEqual(len({o["benchmarkId"] for o in scaffold_rows}), 2)
        for o in scaffold_rows:
            self.assertIn("max_steps=500", o["conditions"])
            self.assertIn("context=1M tokens", o["conditions"])
            if "Terminal-Bench" in o["reportedBenchmarkLabel"]:
                self.assertIn("N=3", o["conditions"])
                self.assertIn("no network access", o["conditions"])
            else:
                self.assertIn("N=8", o["conditions"])

    def test_base_checkpoints_never_inherit_instruct_identity(self):
        base = [o for o in self.data["observations"] if o["sourceTable"] == "base"]
        self.assertTrue(all(o["modelId"].endswith("-base") for o in base))
        self.assertTrue(all("shots=" in o["conditions"] for o in base))
        self.assertFalse(any("Params" in b["name"] for b in self.data["benchmarks"]))

    def test_pinned_source_tampering_prevents_replacing_existing_output(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "scores.json"
            target.write_bytes(b"existing\n")
            with mock.patch.object(importer, "CARD_SHA256", "0" * 64), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(importer.main([], output_path=target), 1)
            self.assertEqual(target.read_bytes(), b"existing\n")

    def test_rebuild_is_deterministic_and_check_is_read_only(self):
        expected = (ROOT / "data/scores/deepseek-v4-1.json").read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "scores.json"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(importer.main([], output_path=target), 0)
                self.assertEqual(target.read_bytes(), expected)
                before = target.stat().st_mtime_ns
                self.assertEqual(importer.main(["--check"], output_path=target), 0)
                self.assertEqual(target.stat().st_mtime_ns, before)
            target.write_text("{}")
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(importer.main(["--check"], output_path=target), 1)
            self.assertEqual(target.read_text(), "{}")


if __name__ == "__main__":
    unittest.main()
