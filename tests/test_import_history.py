"""The history importer reads every observed batch shape and keeps dates honest.

Fixtures in tests/fixtures/history are records copied from the real research
batches (one per observed shape); the few marked SYNTHETIC are copies of a
real record with one field changed, for shapes the batches do not hold today.
No test touches the network.
"""

import contextlib
import importlib.util
import io
import json
import shutil
import socket
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/import-history.py"
FIXTURES = ROOT / "tests/fixtures/history"
HISTORY = ROOT / "data/history"


def setUpModule():
    def refuse(*args, **kwargs):
        raise AssertionError("tests must not use the network")

    global _connect, _create
    _connect, _create = socket.socket.connect, socket.create_connection
    socket.socket.connect = refuse
    socket.create_connection = refuse


def tearDownModule():
    socket.socket.connect = _connect
    socket.create_connection = _create


def load_importer():
    spec = importlib.util.spec_from_file_location("import_history_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ImportHistoryFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.importer = load_importer()
        cls.directory = tempfile.TemporaryDirectory()
        cls.out = Path(cls.directory.name)
        cls.documents = cls.importer.build(FIXTURES, cls.out)
        cls.releases = cls.documents["releases.json"]["releases"]
        cls.lifecycle = cls.documents["lifecycle.json"]["lifecycle"]
        cls.manifest = cls.documents["manifest.json"]

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def release(self, label):
        rows = [row for row in self.releases if row["extra"].get("_fixture") == label]
        self.assertTrue(rows, label)
        return rows[0]

    def lifecycle_row(self, label):
        rows = [row for row in self.lifecycle if row["extra"].get("_fixture") == label]
        self.assertTrue(rows, label)
        return rows[0]

    def test_check_normalisation_table(self):
        self.assertEqual(self.release("confirmed day")["check"], "confirmed")
        self.assertEqual(self.release("confirmed month")["precision"], "month")
        self.assertEqual(self.release("disputed")["check"], "rejected")
        self.assertEqual(self.release("disputed with alternateDate")["check"], "rejected")
        self.assertEqual(self.release("unverified")["check"], "unverified")
        # A null precision leaves the record undated, whatever its status.
        undated = self.release("null precision")
        self.assertEqual(undated["check"], "undated")
        self.assertIsNone(undated["date"])

    def test_single_source_is_never_confirmed(self):
        dated = self.release("SYNTHETIC: single-source with a source date")
        self.assertEqual(dated["check"], "unverified")
        self.assertEqual(dated["verification"]["status"], "single-source")
        found = self.release("single-source, source had no date")
        self.assertEqual(found["check"], "unverified")
        self.assertEqual(found["dateBasis"], "verifier-found")
        self.assertIsNotNone(found["date"])

    def test_corrected_uses_the_corrected_value_only_when_the_source_had_a_date(self):
        corrected = self.release("corrected with a source date")
        self.assertEqual(corrected["check"], "confirmed")
        self.assertNotEqual(corrected["date"], corrected["extra"]["original"]["date"])
        # The verifier found this date alone: shown, flagged, never confirmed.
        found = self.release("corrected, source had no date")
        self.assertEqual(found["check"], "unverified")
        self.assertEqual(found["dateBasis"], "verifier-found")

    def test_flags_and_rules_demote_confirmed_dates(self):
        self.assertEqual(self.release("flagged do not plot")["check"], "unverified")
        early = self.release("SYNTHETIC: confirmed before 2023")
        self.assertEqual((early["check"], early["checkReason"]), ("unverified", "before survey window"))
        no_source = self.release("SYNTHETIC: confirmed without sourceUrl")
        self.assertEqual(no_source["check"], "unverified")

    def test_two_confirmed_records_for_one_key_with_different_dates_are_rejected(self):
        rows = [row for row in self.releases if row["model"] == "Conflict Model"]
        self.assertEqual(len(rows), 2)
        self.assertTrue(all(row["check"] == "rejected" for row in rows))

    def test_identical_duplicates_collapse(self):
        rows = [row for row in self.releases if row["extra"].get("_fixture") == "confirmed day, in UniBench"]
        self.assertEqual(len(rows), 1)

    def test_raw_only_batch_is_unverified(self):
        row = next(row for row in self.releases if row["model"] == "Raw Only Model")
        self.assertEqual((row["check"], row["checkReason"]), ("unverified", "no independent check file"))

    def test_verified_file_wins_over_its_raw_twin(self):
        files = [entry["file"] for entry in self.manifest["from"]]
        self.assertIn("releases-fixture.verified.json", files)
        self.assertNotIn("releases-fixture.json", files)

    def test_provider_canonicalisation(self):
        self.assertEqual(self.release("provider alias xAI")["provider"], "SpaceXAI")

    def test_third_party_surface_never_counts_as_a_release(self):
        row = self.release("third-party surface")
        self.assertFalse(row["useAsRelease"])
        self.assertTrue(row["platform"].startswith("third-party:"))

    def test_chatgpt_rows_are_dropped_and_listed(self):
        self.assertFalse(any(row["extra"].get("_fixture") == "chatgpt surface" for row in self.lifecycle))
        self.assertTrue(any("chatgpt" in entry["reason"] for entry in self.manifest["dropped"]))

    def test_platform_from_surface(self):
        self.assertEqual(self.lifecycle_row("tinker platform")["platform"], "tinker")
        self.assertEqual(self.lifecycle_row("vertex platform")["platform"], "vertex")
        self.assertEqual(self.lifecycle_row("confirmed exact")["platform"], "first-party-api")

    def test_lifecycle_is_judged_on_status_alone(self):
        haiku = self.lifecycle_row("confirmed exact")
        self.assertEqual(haiku["check"], "confirmed")
        self.assertEqual((haiku["retirementDateKind"], haiku["retirementDate"]), ("exact", "2026-04-20"))
        self.assertEqual(self.lifecycle_row("single-source")["check"], "unverified")
        self.assertEqual(self.lifecycle_row("disputed")["check"], "rejected")

    def test_lifecycle_corrections_apply_only_to_named_fields(self):
        named = self.lifecycle_row("corrected with named fields")
        self.assertEqual(named["check"], "confirmed")
        self.assertEqual(named["retirementDateKind"], "exact")
        self.assertIn("original", named["extra"])
        bare = self.lifecycle_row("corrected bare date")
        self.assertEqual(bare["check"], "unverified")
        self.assertIn("correctedDate", bare["extra"])

    def test_null_api_id_is_kept_not_failed(self):
        self.assertIsNone(self.lifecycle_row("null apiId")["apiId"])

    def test_unknown_enum_values_are_reported_not_fatal(self):
        values = {(entry["field"], entry["value"]) for entry in self.manifest["unknownValues"]}
        self.assertIn(("kind", "livestream"), values)
        self.assertIn(("retirementDateKind", "sunset-pending"), values)
        self.assertEqual(self.release("SYNTHETIC: unknown kind")["kind"], "other")
        self.assertEqual(self.lifecycle_row("SYNTHETIC: unknown retirementDateKind")["retirementDateKind"], "none")

    def test_coverage_generation(self):
        coverage = self.documents["coverage.json"]["providers"]
        self.assertEqual(coverage["Anthropic"]["surveyedFrom"], "2023-01-01")
        self.assertEqual(coverage["Anthropic"]["surveyedThrough"], "2026-10-21")
        self.assertEqual(coverage["Meta"]["surveyedThrough"], "2026-10-20")  # the raw-only batch's date
        self.assertNotIn("Tencent", coverage)  # no batch: Not surveyed

    def test_benchmark_versions(self):
        versions = {
            version["extra"].get("_fixture") or version["label"]: version
            for family in self.documents["benchmark-families.json"]["families"]
            for version in family["versions"]
        }
        by_label = {v["label"]: v for v in versions.values()}
        simple = by_label["SimpleQA (original)"]
        self.assertEqual((simple["check"], simple["dateBasis"]), ("confirmed", "source"))
        for version in versions.values():
            if version["dateBasis"] == "verifier-found":
                self.assertEqual(version["check"], "unverified", version["label"])
        self.assertEqual(by_label["v3"]["check"], "undated")
        self.assertEqual(by_label["v3"]["existence"], "unknown")
        self.assertEqual(by_label["RSI Index"]["check"], "rejected")


class ImportHistoryRuleTests(unittest.TestCase):
    def setUp(self):
        self.importer = load_importer()

    def lifecycle(self, kind, **fields):
        record = {
            "provider": "Anthropic", "apiId": "model-x", "model": "Model X",
            "retirementDate": "2026-05-01", "retirementDateKind": kind,
            "sourceUrl": "https://example.org", "sourceType": "secondary",
            "verification": {"status": "confirmed"}, **fields,
        }
        report = self.importer.Report()
        return self.importer.import_lifecycle("t", 0, record, True, report), report

    def test_retirement_kind_table(self):
        expected = {
            "exact": "exact", "retired-on": "exact", "announced-as-already-retired": "exact",
            "service-shutdown": "exact", "end-of-life": "exact", "scheduled-at-release": "exact",
            "not-before": "not-before", "at-earliest": "not-before", "earliest-possible": "not-before",
            "tba": "tba", "none-announced": "tba", "alias-repointed": "none", "redirect": "none",
            "scheduled-then-withdrawn": "none", "conflicting": "none", "tracker-reported": "none",
            "third-party-platform": "third-party-platform", None: "none",
        }
        for raw, normalised in expected.items():
            with self.subTest(raw=raw):
                row, report = self.lifecycle(raw)
                self.assertEqual(row["retirementDateKind"], normalised)
                self.assertEqual(report.unknown, [])
                if normalised == "not-before":
                    self.assertEqual((row["retirementDate"], row["retirementNotBefore"]), (None, "2026-05-01"))
                if normalised in ("none", "tba"):
                    self.assertIsNone(row["retirementDate"])

    def test_tracker_reported_primary_is_exact(self):
        row, _ = self.lifecycle("tracker-reported", sourceType="primary")
        self.assertEqual(row["retirementDateKind"], "exact")

    def test_redirect_and_conflict_overlays(self):
        row, _ = self.lifecycle("alias-repointed", replacement="model-y")
        self.assertEqual(row["routesTo"], "model-y")
        row, _ = self.lifecycle("conflicting")
        self.assertIsNotNone(row["conflict"])

    def test_wrong_type_fails_with_a_field_level_report(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "batches"
            shutil.copytree(FIXTURES, source)
            path = source / "releases-fixture.verified.json"
            document = json.loads(path.read_text())
            document["releases"][2]["apiIds"] = "claude-opus-4-7"
            path.write_text(json.dumps(document))
            with self.assertRaises(self.importer.ShapeError) as raised:
                self.importer.build(source, Path(directory) / "out")
            self.assertIn("releases-fixture:2:apiIds: expected list or null, got str", str(raised.exception))

    def test_a_date_that_is_not_a_calendar_date_is_reported(self):
        report = self.importer.Report()
        row = self.importer.import_release(
            "b", 1,
            {"provider": "Anthropic", "model": "x", "apiIds": [], "kind": "ga", "date": "2025-02-30",
             "precision": "day", "sourceUrl": "https://example.org", "verification": {"status": "confirmed"}},
            True, report,
        )
        self.assertEqual(row["check"], "undated")
        self.assertIn({"at": "b:1", "field": "date", "value": "2025-02-30"}, report.unknown)

    def test_two_confirmed_preview_dates_are_two_previews_not_a_conflict(self):
        report = self.importer.Report()
        record = {"provider": "Google", "model": "Gemini Test", "apiIds": [], "kind": "preview",
                  "precision": "day", "sourceUrl": "https://example.org/p", "verification": {"status": "confirmed"}}
        rows = [
            self.importer.import_release("b", 0, {**record, "date": "2024-02-15"}, True, report),
            self.importer.import_release("b", 1, {**record, "date": "2024-04-09"}, True, report),
            self.importer.import_release("b", 2, {**record, "kind": "ga", "date": "2024-05-01"}, True, report),
            self.importer.import_release("b", 3, {**record, "kind": "ga", "date": "2024-05-14"}, True, report),
        ]
        self.importer.reject_confirmed_conflicts(rows)
        self.assertEqual([row["check"] for row in rows], ["confirmed", "confirmed", "rejected", "rejected"])

    def test_a_date_the_verifier_found_alone_reads_single_source(self):
        report = self.importer.Report()
        row = self.importer.import_release(
            "b", 0,
            {"provider": "MiniMax", "model": "x", "apiIds": [], "kind": "announcement", "date": None,
             "precision": None, "sourceUrl": "https://example.org",
             "verification": {"status": "corrected", "date": "2024-04-17"}},
            True, report,
        )
        self.assertEqual((row["check"], row["dateBasis"]), ("unverified", "verifier-found"))
        self.assertEqual(row["verification"]["status"], "single-source")
        self.assertEqual(row["verification"]["rawStatus"], "corrected")

    def test_missing_provider_fails(self):
        with self.assertRaises(self.importer.ShapeError) as raised:
            self.importer.import_release("b", 4, {"model": "x", "apiIds": []}, True, self.importer.Report())
        self.assertIn("b:4:provider: expected str, got missing", str(raised.exception))

    def test_import_is_deterministic(self):
        with tempfile.TemporaryDirectory() as directory:
            first = self.importer.build(FIXTURES, Path(directory))
            second = self.importer.build(FIXTURES, Path(directory))
            for name in first:
                self.assertEqual(self.importer.serialise(first[name]), self.importer.serialise(second[name]), name)

    def test_coverage_overrides_only_narrow(self):
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)
            (out / "coverage.overrides.json").write_text(json.dumps({
                "Anthropic": {"surveyedFrom": "2024-01-01", "surveyedThrough": "2026-09-30"},
                "Meta": {"surveyedFrom": "2019-01-01", "surveyedThrough": "2027-01-01"},
            }))
            coverage = self.importer.build(FIXTURES, out)["coverage.json"]["providers"]
            self.assertEqual((coverage["Anthropic"]["surveyedFrom"], coverage["Anthropic"]["surveyedThrough"]), ("2024-01-01", "2026-09-30"))
            self.assertEqual((coverage["Meta"]["surveyedFrom"], coverage["Meta"]["surveyedThrough"]), ("2023-01-01", "2026-10-20"))

    def test_check_skips_when_the_source_directory_is_absent(self):
        stdout = io.StringIO()
        with contextlib.redirect_stdout(stdout):
            code = self.importer.main(["--check", "--from", str(ROOT / "no-such-directory")])
        self.assertEqual(code, 0)
        self.assertIn("skipped: source directory absent", stdout.getvalue())

    def test_evidence_is_trimmed_on_a_word_boundary(self):
        text = "word " * 100
        trimmed = self.importer.trim(text)
        self.assertLessEqual(len(trimmed), 300)
        self.assertTrue(trimmed.endswith("word…"))


class CommittedHistoryTests(unittest.TestCase):
    """The committed import, as the views read it."""

    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((HISTORY / "manifest.json").read_text())
        cls.lifecycle = json.loads((HISTORY / "lifecycle.json").read_text())["lifecycle"]
        cls.releases = json.loads((HISTORY / "releases.json").read_text())["releases"]

    def test_no_unknown_values_wait_for_a_mapping(self):
        self.assertEqual(self.manifest["unknownValues"], [])

    def test_imported_at_is_an_input_date(self):
        self.assertRegex(self.manifest["importedAt"], r"^\d{4}-\d{2}-\d{2}$")

    def test_claude_3_haiku_lifecycle_row(self):
        rows = [row for row in self.lifecycle if row["apiId"] == "claude-3-haiku-20240307"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(
            (rows[0]["retirementDateKind"], rows[0]["retirementDate"], rows[0]["check"]),
            ("exact", "2026-04-20", "confirmed"),
        )

    def test_no_verifier_found_date_reads_confirmed_or_corrected(self):
        families = json.loads((HISTORY / "benchmark-families.json").read_text())["families"]
        rows = [*self.releases, *(v for f in families for v in f["versions"])]
        found = [row for row in rows if row.get("dateBasis") == "verifier-found"]
        self.assertTrue(found)
        for row in found:
            self.assertEqual(row["check"], "unverified")
            self.assertEqual(row["verification"]["status"], "single-source")

    def test_no_chatgpt_row_survives(self):
        self.assertFalse(any("chatgpt" in json.dumps(row.get("extra", {})).lower() and row["platform"] == "chatgpt" for row in self.lifecycle))

    def test_confirmed_dates_have_sources_and_are_in_the_survey_window(self):
        for row in self.releases:
            if row["check"] == "confirmed":
                self.assertTrue(row["sourceUrl"], row["ref"])
                self.assertGreaterEqual(row["date"], "2023-01-01", row["ref"])
                self.assertIn(row["verification"]["status"], ("confirmed", "corrected"), row["ref"])
                self.assertEqual(row["dateBasis"], "source", row["ref"])

    def test_check_is_clean_or_skipped(self):
        importer = load_importer()
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = importer.main(["--check"])
        self.assertEqual(code, 0, stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
