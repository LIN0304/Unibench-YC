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


class DatesPassShapeTests(unittest.TestCase):
    """The dates pass, as six agents wrote it (tests/fixtures/history/bench-dates.verified.json).

    Each fixture record is copied verbatim from one bench batch after the
    dates pass; ``_fixture`` names the shape. The verdict sits in
    verification.dateStatus (coding-agents, safety), in dateStatus on the
    version (safety) or in verification.status with pass "dates"
    (knowledge, math, multimodal, unresolved); the other dates sit in
    dayCandidates / dayCandidate / disputedDates / alternates /
    alternateDate / alternateDates / candidateDates.
    """

    @classmethod
    def setUpClass(cls):
        cls.importer = load_importer()
        cls.directory = tempfile.TemporaryDirectory()
        documents = cls.importer.build(FIXTURES, Path(cls.directory.name))
        cls.versions = {
            version["extra"]["_fixture"]: version
            for family in documents["benchmark-families.json"]["families"]
            if family["batch"] == "bench-dates"
            for version in family["versions"]
        }
        cls.manifest = documents["manifest.json"]

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def shape(self, label):
        self.assertIn(label, self.versions)
        return self.versions[label]

    def dates(self, rows):
        return [row["date"] for row in rows]

    # (fixture, dateStatus, check, read from, date, precision)
    TABLE = (
        ("coding: dateStatus confirmed month, dayCandidates", "confirmed", "confirmed", "verification.dateStatus", "2026-07", "month"),
        ("coding: dateStatus single-source, existence confirmed", "single-source", "unverified", "verification.dateStatus", "2026-05-06", "day"),
        ("coding: dateStatus disputed, dayCandidates + candidateDates", "disputed", "rejected", "verification.dateStatus", "2025-02", "month"),
        ("coding: existence confirmed, dateStatus disputed", "disputed", "rejected", "verification.dateStatus", "2025-12-18", "day"),
        ("coding: undated, old disputed bound", "undated", "undated", None, None, None),
        # The three below were confirmed by the dates pass, but an earlier pass
        # had written "corrected" (the source record had no date): a
        # verifier-only find, so single-source (owner rule).
        ("safety: corrected existence, dateStatus confirmed, dayCandidates", "single-source", "unverified", "verification.dateStatus", "2025-06", "month"),
        ("safety: dateStatus single-source on both", "single-source", "unverified", "verification.dateStatus", "2024-03-20", "day"),
        ("safety: undated, port-merge date", "undated", "undated", None, None, None),
        ("knowledge: disputed, disputedDates", "disputed", "rejected", "verification.status", "2026-02-04", "day"),
        ("knowledge: single-source", "single-source", "unverified", "verification.status", "2025-02-25", "day"),
        ("knowledge: confirmed month, verified true", "single-source", "unverified", "verification.status", "2025-01", "month"),
        ("math: confirmed month, dayCandidates objects", "confirmed", "confirmed", "verification.status", "2024-11", "month"),
        ("math: disputed, alternates", "disputed", "rejected", "verification.status", "2026-01-27", "day"),
        ("math: undated, exists unknown", "undated", "undated", None, None, None),
        ("math: undated, earlier-pass year", "undated", "undated", None, None, None),
        ("multimodal: confirmed month, dayCandidate", "single-source", "unverified", "verification.status", "2025-11", "month"),
        ("multimodal: disputed, alternateDate", "disputed", "rejected", "verification.status", "2024-05-31", "day"),
        ("unresolved: disputed, alternateDates", "disputed", "rejected", "verification.status", "2024-12-19", "day"),
        ("unresolved: single-source, previous corrected", "single-source", "unverified", "verification.status", "2023-05-15", "day"),
    )

    def test_every_shape_reads_the_dates_pass_verdict(self):
        self.assertEqual(len(self.versions), len(self.TABLE))
        for label, status, check, field, date, precision in self.TABLE:
            with self.subTest(label):
                row = self.shape(label)
                self.assertEqual(
                    (row["dateStatus"], row["check"], row["dateStatusFrom"], row["date"], row["precision"]),
                    (status, check, field, date, precision),
                )

    def test_an_existence_word_never_reads_as_the_date_word(self):
        # coding-agents and safety kept the existence check in verification.status.
        row = self.shape("coding: dateStatus single-source, existence confirmed")
        self.assertEqual(row["verification"]["status"], "single-source")
        self.assertEqual(row["verification"]["existenceStatus"], "confirmed")
        self.assertEqual(row["existence"], "catalog")
        fortress = self.shape("safety: corrected existence, dateStatus confirmed, dayCandidates")
        self.assertEqual(fortress["verification"]["existenceStatus"], "corrected")
        self.assertEqual(fortress["verification"]["existenceUrl"], "https://arxiv.org/abs/2506.14922")

    def test_verified_set_by_the_dates_pass_is_not_an_existence_check(self):
        # knowledge set verified: true for a confirmed date; existence stays the catalog's.
        self.assertEqual(self.shape("knowledge: confirmed month, verified true")["existence"], "catalog")
        self.assertEqual(self.shape("math: undated, exists unknown")["existence"], "unknown")

    def test_month_agreement_keeps_its_day_candidates(self):
        self.assertEqual(self.dates(self.shape("coding: dateStatus confirmed month, dayCandidates")["dayCandidates"]), ["2026-07-22"])
        self.assertEqual(
            self.dates(self.shape("safety: corrected existence, dateStatus confirmed, dayCandidates")["dayCandidates"]),
            ["2025-06-17", "2025-06-18"],
        )
        math = self.shape("math: confirmed month, dayCandidates objects")["dayCandidates"]
        self.assertEqual(self.dates(math), ["2024-11-07", "2024-11-08"])
        self.assertEqual(math[1]["sourceUrl"], "https://epoch.ai/frontiermath/the-benchmark")
        self.assertEqual(self.dates(self.shape("multimodal: confirmed month, dayCandidate")["dayCandidates"]), ["2025-11-13"])

    def test_a_dispute_keeps_every_candidate_date(self):
        expected = {
            "coding: dateStatus disputed, dayCandidates + candidateDates": ["2025-02", "2024-12-03", "2025-02-14"],
            "coding: existence confirmed, dateStatus disputed": ["2025-12-18", "2026-01-31"],
            "knowledge: disputed, disputedDates": ["2026-02-04", "2026-01-06"],
            "math: disputed, alternates": ["2026-01-27", "2026-07"],
            "multimodal: disputed, alternateDate": ["2024-05-31", "2024-06-03"],
            "unresolved: disputed, alternateDates": ["2024-12-19", "2024-12-20"],
        }
        for label, dates in expected.items():
            with self.subTest(label):
                row = self.shape(label)
                self.assertEqual(self.dates(row["candidates"]), dates)
                self.assertEqual(row["candidates"][0]["date"], row["date"])
                self.assertEqual(row["dayCandidates"], [])
        alternates = self.shape("math: disputed, alternates")["candidates"]
        self.assertEqual(alternates[1], {
            "date": "2026-07", "precision": "month", "sourceUrl": "https://epoch.ai/frontiermath/open-problems/about/faq",
            "note": "project launch per Epoch FAQ", "from": ["verification.alternates"],
        })
        # A description in "source" is a note, never a URL.
        annie = self.shape("knowledge: disputed, disputedDates")["candidates"][1]
        self.assertIsNone(annie["sourceUrl"])
        self.assertIn("annielytics", annie["note"])

    def test_source_urls_list_every_url_the_date_rests_on(self):
        atlas = self.shape("coding: existence confirmed, dateStatus disputed")
        self.assertEqual(atlas["sourceUrls"], ["https://labs.scale.com/papers/mcpatlas", "https://arxiv.org/abs/2602.00933"])
        confirmed = self.shape("coding: dateStatus confirmed month, dayCandidates")
        self.assertEqual(len(confirmed["sourceUrls"]), 2)
        self.assertEqual(self.shape("safety: undated, port-merge date")["sourceUrls"], [])

    def test_undated_stays_undated(self):
        # An earlier pass's port-merge date or article-id year is not a release
        # date the dates pass accepted.
        for label in ("safety: undated, port-merge date", "math: undated, earlier-pass year", "coding: undated, old disputed bound"):
            with self.subTest(label):
                row = self.shape(label)
                self.assertEqual((row["date"], row["dateBasis"], row["candidates"], row["dayCandidates"]), (None, None, [], []))

    def test_only_confirmed_reads_confirmed(self):
        for label, row in self.versions.items():
            with self.subTest(label):
                self.assertEqual(row["check"] == "confirmed", row["dateStatus"] == "confirmed")
                self.assertEqual(row["check"], self.importer.DATE_STATUS_CHECK[row["dateStatus"]])
                if row["dateStatus"] == "confirmed":
                    self.assertTrue(row["sourceUrl"])
                if row["dateStatus"] == "disputed":
                    self.assertGreaterEqual(len(row["candidates"]), 2)

    def test_manifest_counts_the_four_words(self):
        dates = self.manifest["counts"]["benchmarkVersionDates"]
        self.assertEqual(set(dates), {"confirmed", "single-source", "disputed", "undated"})


class DatesPassRuleTests(unittest.TestCase):
    def setUp(self):
        self.importer = load_importer()

    def bench(self, version, dated_by_pass=True, verified_file=True):
        report = self.importer.Report()
        record = {"version": "1.0", "catalogIds": [], "relation": "version-of", "sourceUrl": "https://example.org/a", **version}
        return self.importer.import_bench_version("b:0:versions[0]", record, verified_file, report, dated_by_pass), report

    def test_a_dates_pass_summary_is_found_where_each_agent_put_it(self):
        find = self.importer.dates_pass_of
        self.assertIsNotNone(find({"datesPass": {"pass": "dates"}}))  # multimodal, safety
        self.assertIsNotNone(find({"verificationPassDates": {}}))  # knowledge, unresolved
        self.assertIsNotNone(find({"verification": {"datesPass": {}}}))  # coding-agents, math
        self.assertIsNone(find({"verification": {"pass3": {}}}))

    def test_a_version_level_date_status_is_read(self):
        # The raw coding-agents and safety twins carry dateStatus on the version.
        row, _ = self.bench({"releaseDate": "2025-04", "precision": "month", "dateStatus": "confirmed",
                             "verification": {"status": "confirmed", "url": "https://example.org/b"}})
        self.assertEqual((row["dateStatus"], row["dateStatusFrom"], row["date"]), ("confirmed", "dateStatus", "2025-04"))
        self.assertEqual(row["verification"]["existenceStatus"], "confirmed")

    def test_two_places_that_disagree_are_reported_and_the_cautious_word_wins(self):
        row, report = self.bench({"releaseDate": "2025-04-01", "precision": "day", "dateStatus": "confirmed",
                                  "verification": {"status": "confirmed", "dateStatus": "single-source"}})
        self.assertEqual(row["dateStatus"], "single-source")
        self.assertEqual([entry["field"] for entry in report.unknown], ["dateStatus"])

    def test_corrected_without_a_source_date_is_single_source(self):
        # Owner rule: a verifier-only find is never confirmed.
        for verification in (
            {"status": "corrected", "date": "2024-04-17", "url": "https://example.org/v"},
            {"status": "confirmed", "dateStatus": "corrected", "foundDate": "2024-04-17", "url": "https://example.org/v"},
        ):
            with self.subTest(verification):
                row, _ = self.bench({"releaseDate": None, "precision": None, "verification": verification})
                self.assertEqual((row["dateStatus"], row["check"], row["dateBasis"]), ("single-source", "unverified", "verifier-found"))
                self.assertEqual(row["verification"]["status"], "single-source")

    def test_a_dates_pass_never_confirms_an_earlier_corrected_find(self):
        # Owner rule: "corrected" where the source record had no date is a
        # verifier-only find, single-source and never confirmed, even when a
        # later dates pass found two sources. Each agent kept the earlier
        # word somewhere else.
        dated = {"releaseDate": "2025-04", "precision": "month"}
        earlier = {"status": "corrected", "date": "2025-04", "url": "https://example.org/e"}
        shapes = {
            "verification.status beside dateStatus (coding, safety)": {
                "verification": {"status": "corrected", "dateStatus": "confirmed", "url": "https://example.org/b"}},
            "datePassPreviousStatus (safety)": {
                "verification": {"status": "confirmed", "dateStatus": "confirmed", "datePassPreviousStatus": "corrected"}},
            "verificationPrevious (knowledge, multimodal)": {
                "verification": {"status": "confirmed", "pass": "dates"}, "verificationPrevious": earlier},
            "verification.priorPass (math)": {
                "verification": {"status": "confirmed", "pass": "dates", "priorPass": earlier}},
            "verification.previous (unresolved)": {
                "verification": {"status": "confirmed", "pass": "dates", "previous": earlier}},
            "verification.previousStatus (unresolved)": {
                "verification": {"status": "confirmed", "pass": "dates", "previousStatus": "corrected"}},
        }
        for label, shape in shapes.items():
            with self.subTest(label):
                row, report = self.bench({**dated, **shape})
                self.assertEqual(
                    (row["dateStatus"], row["check"], row["dateBasis"], row["date"], row["precision"]),
                    ("single-source", "unverified", "verifier-found", "2025-04", "month"),
                )
                self.assertEqual((row["verification"]["status"], row["verification"]["rawStatus"]), ("single-source", "confirmed"))
                self.assertEqual(report.unknown, [])

    def test_an_earlier_corrected_find_keeps_a_dispute_and_stays_undated(self):
        earlier = {"status": "corrected", "date": "2024-05-31", "url": "https://example.org/e"}
        disputed, _ = self.bench({"releaseDate": "2024-05-31", "precision": "day", "alternateDate": "2024-06-03",
                                  "verification": {"status": "disputed", "pass": "dates"}, "verificationPrevious": earlier})
        self.assertEqual((disputed["dateStatus"], disputed["check"]), ("disputed", "rejected"))
        self.assertEqual([c["date"] for c in disputed["candidates"]], ["2024-05-31", "2024-06-03"])
        undated, _ = self.bench({"releaseDate": None, "precision": None,
                                 "verification": {"status": "undated", "pass": "dates"}, "verificationPrevious": earlier})
        self.assertEqual((undated["dateStatus"], undated["date"], undated["dateBasis"]), ("undated", None, None))
        single, _ = self.bench({"releaseDate": "2024-05-31", "precision": "day",
                                "verification": {"status": "single-source", "pass": "dates"}, "verificationPrevious": earlier})
        self.assertEqual((single["dateStatus"], single["dateBasis"]), ("single-source", "verifier-found"))

    def test_an_earlier_confirmed_word_lets_the_dates_pass_confirm(self):
        for shape in (
            {"verification": {"status": "confirmed", "dateStatus": "confirmed"}},
            {"verification": {"status": "confirmed", "pass": "dates"},
             "verificationPrevious": {"status": "confirmed", "url": "https://example.org/e"}},
        ):
            with self.subTest(shape):
                row, _ = self.bench({"releaseDate": "2025-04", "precision": "month", **shape})
                self.assertEqual((row["dateStatus"], row["check"], row["dateBasis"]), ("confirmed", "confirmed", "source"))

    def test_a_raw_only_batch_never_reads_confirmed(self):
        row, _ = self.bench({"releaseDate": "2025-04-01", "precision": "day", "dateStatus": "confirmed"}, verified_file=False)
        self.assertEqual((row["dateStatus"], row["check"]), ("single-source", "unverified"))

    def test_confirmed_without_a_source_url_is_single_source(self):
        row, _ = self.bench({"releaseDate": "2025-04-01", "precision": "day", "sourceUrl": None,
                             "verification": {"status": "confirmed", "pass": "dates"}})
        self.assertEqual(row["dateStatus"], "single-source")
        self.assertEqual(row["verification"]["rawStatus"], "confirmed")

    def test_a_candidate_that_is_not_a_date_fails_with_a_field_level_report(self):
        with self.assertRaises(self.importer.ShapeError) as raised:
            self.bench({"releaseDate": "2025-04-01", "precision": "day", "alternateDate": "early 2025",
                        "verification": {"status": "disputed", "pass": "dates"}})
        self.assertIn("b:0:versions[0]:version.alternateDate[0].date: expected a calendar date", str(raised.exception))

    def test_a_legacy_batch_keeps_the_verifier_found_date(self):
        # Before a dates pass, a date the verifier found alone was shown as single-source.
        row, _ = self.bench({"releaseDate": None, "precision": None,
                             "verification": {"status": "single-source", "date": "2026-02", "url": "https://example.org/p"}},
                            dated_by_pass=False)
        self.assertEqual((row["dateStatus"], row["date"], row["dateBasis"]), ("single-source", "2026-02", "verifier-found"))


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

    def test_benchmark_versions_carry_the_dates_pass_word(self):
        families = json.loads((HISTORY / "benchmark-families.json").read_text())["families"]
        check_of = {"confirmed": "confirmed", "single-source": "unverified", "disputed": "rejected", "undated": "undated"}
        for family in families:
            for row in family["versions"]:
                where = f"{family['ref']} {row['label']}"
                self.assertIn(row["dateStatus"], check_of, where)
                self.assertEqual(row["check"], check_of[row["dateStatus"]], where)
                if row["dateStatus"] == "undated":
                    self.assertEqual((row["date"], row["sourceUrls"], row["candidates"]), (None, [], []), where)
                else:
                    self.assertTrue(row["date"] and row["precision"], where)
                if row["dateStatus"] == "confirmed":
                    self.assertTrue(row["sourceUrl"], where)
                if row["dateStatus"] == "disputed":
                    self.assertGreaterEqual(len(row["candidates"]), 2, where)

    def test_each_batch_matches_its_own_dates_pass_counts(self):
        """The versions read from a dates-pass verdict add up to that pass's summary."""
        families = json.loads((HISTORY / "benchmark-families.json").read_text())["families"]
        read = {}
        for family in families:
            for row in family["versions"]:
                if row["dateStatusFrom"]:
                    counts = read.setdefault(family["batch"], {"confirmed": 0, "single-source": 0, "disputed": 0})
                    # The pass's own word: a rule may have demoted it (a
                    # verifier-only find), and the view keeps it in rawStatus.
                    counts[row["verification"].get("rawStatus", row["dateStatus"])] += 1
        aliases = {"singleSource": "single-source"}
        checked = 0
        for batch, summary in self.manifest["summaries"].items():
            dates_pass = summary.get("datesPass") or summary.get("verificationPassDates") or (summary.get("verification") or {}).get("datesPass")
            if not dates_pass or not batch.startswith("bench-"):
                continue
            # counts (coding, knowledge, math), datedVersions (multimodal) or
            # flat keys (safety, unresolved).
            stated = next(
                (dates_pass[key] for key in ("counts", "datedVersions") if isinstance(dates_pass.get(key), dict)),
                dates_pass,
            )
            stated = {aliases.get(key, key): value for key, value in stated.items()}
            for word in ("confirmed", "single-source", "disputed"):
                self.assertEqual(read.get(batch, {}).get(word, 0), stated.get(word, 0), f"{batch} {word}")
            checked += 1
        self.assertEqual(checked, 6)

    def test_check_is_clean_or_skipped(self):
        importer = load_importer()
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = importer.main(["--check"])
        self.assertEqual(code, 0, stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
