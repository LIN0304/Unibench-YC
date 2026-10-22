"""The benchmark family build merges sourced history without inventing versions.

Each rule runs on a small curator and history built in the test; the
committed files are checked too. No test touches the network.
"""

import contextlib
import copy
import importlib.util
import io
import json
import socket
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/build-benchmark-families.py"
FAMILIES = ROOT / "data/benchmarks/families.json"
RECORDS = ROOT / "data/benchmarks/record-families.json"
CURATOR = ROOT / "data/benchmarks/curator.json"
ATLAS = ROOT / "data/raw/atlas.json"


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


def load_builder():
    spec = importlib.util.spec_from_file_location("benchmark_families_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def version(label, check="unverified", date="2025-05-19", existence="catalog", catalog_ids=(), relation="version-of", url="https://example.org/v"):
    return {
        "label": label, "fullLabel": label, "catalogIds": list(catalog_ids), "relation": relation,
        "existence": existence, "date": date if check != "undated" else None,
        "precision": "day" if check != "undated" else None, "dateKind": "release",
        "dateBasis": "source" if check == "confirmed" else "verifier-found", "check": check,
        "sourceUrl": url, "evidence": "e", "verification": {"status": check, "url": url},
    }


class FamilyRuleTests(unittest.TestCase):
    def setUp(self):
        self.builder = load_builder()
        self.curator = {
            "families": [
                {
                    "id": "toy-bench", "label": "Toy Bench", "domain": "agents", "kind": "benchmark-family",
                    "hubRecord": None, "members": [], "versionOrder": ["1.0", "2.0"],
                    "versions": [
                        {"id": "1.0", "label": "1.0", "aliases": [], "records": ["T1"], "released": None},
                        {"id": "2.0", "label": "2.0", "aliases": [], "records": ["T2"], "released": None},
                        {"id": "beta", "label": "beta", "aliases": [], "records": ["T5"], "released": None},
                    ],
                    "tracks": [], "implementations": [], "seedIds": [], "related": [], "unresolved": [],
                    "provenance": {"structure": "curator"},
                },
                {
                    "id": "other-bench", "label": "Other Bench", "domain": "coding", "kind": "benchmark-family",
                    "hubRecord": None, "members": ["T3"], "versionOrder": None, "versions": [], "tracks": [],
                    "implementations": [], "seedIds": [], "related": [], "unresolved": [],
                    "provenance": {"structure": "curator"},
                },
            ],
            "aliases": {}, "records": {},
        }
        self.atlas = {"benchmarks": [{"id": rid, "name": rid} for rid in ("T1", "T2", "T3", "T5")]}
        self.reviews = {"catalogMappings": []}

    def history(self, *versions, family_id="toy-bench", label="Toy Bench"):
        return {"families": [{"batch": "b", "ref": "b#0", "familyId": family_id, "label": label, "versions": list(versions), "catalogIds": []}]}

    def build(self, history):
        families, records, unresolved = self.builder.build(self.curator, history, self.atlas, self.reviews)
        return {family["id"]: family for family in families}, records, unresolved

    def released(self, families, family_id, version_id):
        return next(v for v in families[family_id]["versions"] if v["id"] == version_id).get("released")

    def test_a_curated_date_is_never_overwritten(self):
        self.curator["families"][0]["versions"][0]["released"] = {
            "date": "2025-01-01", "precision": "day", "check": "confirmed", "sourceUrl": "https://example.org/c",
        }
        families, _, _ = self.build(self.history(version("1.0", check="confirmed", date="2025-02-02", catalog_ids=["T1"])))
        released = self.released(families, "toy-bench", "1.0")
        self.assertEqual(released["date"], "2025-01-01")
        self.assertEqual((released["check"], released["dateStatus"]), ("rejected", "disputed"))
        self.assertEqual(released["alternatives"][0]["date"], "2025-02-02")

    def test_an_agreeing_history_date_leaves_the_curated_one(self):
        self.curator["families"][0]["versions"][0]["released"] = {"date": "2025-01-01", "check": "confirmed"}
        families, _, _ = self.build(self.history(version("1.0", check="confirmed", date="2025-01-01", catalog_ids=["T1"])))
        self.assertEqual(self.released(families, "toy-bench", "1.0")["check"], "confirmed")

    def test_two_confirmed_history_dates_that_disagree_are_rejected(self):
        families, _, _ = self.build(self.history(
            version("1.0", check="confirmed", date="2025-01-01", catalog_ids=["T1"], url="https://example.org/a"),
            version("1.0", check="confirmed", date="2025-03-01", catalog_ids=["T1"], url="https://example.org/b"),
        ))
        released = self.released(families, "toy-bench", "1.0")
        self.assertEqual((released["check"], released["dateStatus"]), ("rejected", "disputed"))
        self.assertEqual(len(released["alternatives"]), 1)
        self.assertEqual([c["date"] for c in released["candidates"]], ["2025-01-01", "2025-03-01"])

    def test_matching_by_label_when_the_record_is_not_named(self):
        families, _, _ = self.build(self.history(version("v2.0.0", check="unverified")))
        self.assertEqual(self.released(families, "toy-bench", "2.0")["date"], "2025-05-19")

    def test_sourced_only_versions_need_a_confirmed_existence_check(self):
        families, _, _ = self.build(self.history(
            version("3.0", existence="confirmed"),
            version("4.0", existence="unverified"),
        ))
        ids = {v["id"]: v for v in families["toy-bench"]["versions"]}
        self.assertTrue(ids["3.0"]["sourcedOnly"])
        self.assertNotIn("4.0", ids)
        self.assertIn("Unverified version: 4.0", families["toy-bench"]["unresolved"])
        # Not drawn, but the family keeps it and its date as sourced.
        unplaced = families["toy-bench"]["unplacedVersions"]
        self.assertEqual([(u["label"], u["existence"], u["released"]["date"]) for u in unplaced], [("4.0", "unverified", "2025-05-19")])
        self.assertNotIn("evidence", unplaced[0]["released"])

    def test_a_date_keeps_its_status_sources_and_candidates(self):
        month = {
            **version("1.0", check="confirmed", date="2025-05", catalog_ids=["T1"]),
            "precision": "month", "dateStatus": "confirmed",
            "verification": {"status": "confirmed", "url": "https://example.org/second"},
            "sourceUrls": ["https://example.org/v", "https://example.org/second"],
            "dayCandidates": [{"date": "2025-05-19", "precision": "day", "sourceUrl": None, "note": None, "from": ["version.dayCandidates"]}],
            "candidates": [],
        }
        disputed = {
            **version("2.0", check="rejected", catalog_ids=["T2"]),
            "dateStatus": "disputed",
            "sourceUrls": ["https://example.org/v", "https://example.org/other"],
            "dayCandidates": [],
            "candidates": [
                {"date": "2025-05-19", "precision": "day", "sourceUrl": "https://example.org/v", "note": None, "from": ["releaseDate"]},
                {"date": "2025-06-02", "precision": "day", "sourceUrl": "https://example.org/other", "note": "README", "from": ["version.alternateDates"]},
            ],
        }
        single = {**version("beta", check="unverified", catalog_ids=["T5"]), "dateStatus": "single-source", "dateBasis": "source"}
        families, _, _ = self.build(self.history(month, disputed, single))
        one = self.released(families, "toy-bench", "1.0")
        self.assertEqual((one["date"], one["precision"], one["check"], one["dateStatus"]), ("2025-05", "month", "confirmed", "confirmed"))
        self.assertEqual(one["sources"], ["https://example.org/second"])
        self.assertEqual(one["dayCandidates"], ["2025-05-19"])
        self.assertNotIn("verification", one)
        two = self.released(families, "toy-bench", "2.0")
        self.assertEqual((two["check"], two["dateStatus"]), ("rejected", "disputed"))
        self.assertEqual(two["candidates"], [
            {"date": "2025-05-19", "precision": "day", "sourceUrl": "https://example.org/v"},
            {"date": "2025-06-02", "precision": "day", "sourceUrl": "https://example.org/other"},
        ])
        beta = self.released(families, "toy-bench", "beta")
        self.assertEqual((beta["check"], beta["dateStatus"]), ("unverified", "single-source"))
        self.assertNotIn("dateBasis", self.builder.compact(beta))

    def test_history_without_a_date_status_reads_it_from_the_check(self):
        families, _, _ = self.build(self.history(version("1.0", check="unverified", catalog_ids=["T1"])))
        self.assertEqual(self.released(families, "toy-bench", "1.0")["dateStatus"], "single-source")

    def test_order_comes_only_from_the_curator(self):
        families, _, _ = self.build(self.history(version("3.0", existence="confirmed")))
        family = families["toy-bench"]
        self.assertEqual(family["versionOrder"], ["1.0", "2.0"])
        # Versions outside the curated order follow it and are named.
        self.assertEqual([v["id"] for v in family["versions"]], ["1.0", "2.0", "3.0", "beta"])
        self.assertTrue(any(note.startswith("Order not established") for note in family["unresolved"]))
        self.assertIsNone(families["other-bench"].get("versionOrder"))

    def test_batch_structure_never_moves_a_curator_record(self):
        families, records, _ = self.build(self.history(version("1.0", catalog_ids=["T3"])))
        self.assertEqual(records["T3"][0], "other-bench")
        self.assertTrue(any("T3" in note for note in families["toy-bench"]["unresolved"]))

    def test_a_record_in_two_families_stops_the_build(self):
        self.curator["families"][1]["members"].append("T1")
        with self.assertRaises(self.builder.BuildError):
            self.build({"families": []})

    def test_an_unmatched_batch_family_is_reported(self):
        _, _, unresolved = self.build(self.history(version("1", existence="unverified"), family_id="ghost-bench", label="Ghost Bench"))
        self.assertTrue(any("no matching family" in note for note in unresolved))

    def test_a_port_date_stays_on_the_port_unless_the_row_dates_the_version(self):
        self.curator["families"][1]["implementations"] = [{"label": "Inspect", "records": ["T5x"], "version": None}]
        self.atlas["benchmarks"].append({"id": "T5x", "name": "T5x"})
        families, _, _ = self.build(self.history(version("port", relation="implements", catalog_ids=["T5x"]), family_id="other-bench"))
        self.assertEqual(families["other-bench"]["implementations"][0]["released"]["date"], "2025-05-19")


class CommittedFamilyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.document = json.loads(FAMILIES.read_text())
        cls.families = {family["id"]: family for family in cls.document["families"]}
        cls.records = json.loads(RECORDS.read_text())
        cls.atlas = json.loads(ATLAS.read_text())

    def test_every_catalog_record_has_exactly_one_family(self):
        ids = {record["id"] for record in self.atlas["benchmarks"]}
        self.assertEqual(set(self.records), ids)
        self.assertEqual(len(self.records), 527)

    def test_curator_decisions(self):
        self.assertNotEqual(self.records["B0295"][0], "arc-agi")
        self.assertNotEqual(self.records["B0127"][0], "terminal-bench")
        self.assertEqual(self.records["B0451"][0], "terminal-bench")
        self.assertNotEqual(self.records["B0420"][0], self.records["B0522"][0])
        terminal = self.families["terminal-bench"]
        self.assertEqual(terminal["versionOrder"], ["2.0", "2.1", "3.0", "4.0"])
        self.assertEqual(next(v for v in terminal["versions"] if v["id"] == "3.0")["formerly"], "FrontierBench")

    def test_frontiermath_has_no_unconfirmed_versions(self):
        versions = [v["id"] for v in self.families["frontiermath"]["versions"]]
        self.assertEqual(versions, ["v2"])

    def test_sourced_only_versions_are_confirmed_to_exist(self):
        for family in self.document["families"]:
            for entry in family.get("versions", []):
                if entry.get("sourcedOnly"):
                    self.assertEqual(entry["existence"]["check"], "confirmed", family["id"])
                    self.assertTrue(entry["existence"]["sourceUrl"], family["id"])

    def test_confirmed_dates_have_a_source_and_found_dates_are_not_confirmed(self):
        def dates(family):
            yield family.get("released")
            for key in ("versions", "tracks", "implementations"):
                for node in family.get(key, []):
                    yield node.get("released")

        for family in self.document["families"]:
            for released in filter(None, dates(family)):
                if released["check"] == "confirmed":
                    self.assertTrue(released["sourceUrl"], family["id"])
                    # dateBasis is left out when it is the default, "source".
                    self.assertIn(released.get("dateBasis"), (None, "source"), family["id"])
                if released.get("dateBasis") == "verifier-found":
                    self.assertNotEqual(released["check"], "confirmed", family["id"])

    def dated_nodes(self):
        for family in self.document["families"]:
            nodes = [family, *(n for key in ("versions", "tracks", "implementations") for n in family.get(key, []))]
            nodes += family.get("unplacedVersions", [])
            for node in nodes:
                if node.get("released"):
                    yield family["id"], node["released"]

    def test_every_date_carries_the_dates_pass_word(self):
        check_of = {"confirmed": "confirmed", "single-source": "unverified", "disputed": "rejected"}
        seen = set()
        for family_id, released in self.dated_nodes():
            self.assertIn(released["dateStatus"], check_of, family_id)
            seen.add(released["dateStatus"])
            self.assertEqual(released["check"], check_of[released["dateStatus"]], family_id)
            if released["dateStatus"] == "disputed":
                # A dispute keeps every candidate date, the drawn-from one first.
                self.assertGreaterEqual(len(released["candidates"]), 2, family_id)
                self.assertEqual(released["candidates"][0]["date"], released["date"], family_id)
            for url in [released["sourceUrl"], *released.get("sources", [])]:
                self.assertTrue(url.startswith("http"), family_id)
        self.assertEqual(seen, set(check_of))

    def test_terminal_bench_versions_sit_in_one_family_with_their_dates(self):
        terminal = self.families["terminal-bench"]
        for rid in ("B0126", "B0450", "B0451", "B0452", "B0125"):
            self.assertEqual(self.records[rid][0], "terminal-bench", rid)
        dates = {v["id"]: (v["released"]["date"], v["released"]["precision"], v["released"]["dateStatus"]) for v in terminal["versions"]}
        self.assertEqual(dates, {
            "2.0": ("2025-11-07", "day", "confirmed"),
            "2.1": ("2026-05-06", "day", "single-source"),
            "3.0": ("2026-07", "month", "confirmed"),
            "4.0": ("2026-08", "month", "confirmed"),
        })
        self.assertEqual(next(v for v in terminal["versions"] if v["id"] == "3.0")["released"]["dayCandidates"], ["2026-07-22"])
        # 1.0 has no catalog record and no confirmed existence check: not
        # drawn, but kept in the family with its sourced date.
        one = next(u for u in terminal["unplacedVersions"] if u["label"] == "1.0")
        self.assertEqual((one["released"]["date"], one["released"]["dateStatus"], one["released"]["dayCandidates"]), ("2025-05", "confirmed", ["2025-05-19"]))
        self.assertEqual(terminal["released"]["date"], "2025-05")
        for family in self.document["families"]:
            if family["id"] != "terminal-bench":
                labels = [u["label"] for u in family.get("unplacedVersions", [])]
                self.assertFalse(any(label.startswith("Terminal-Bench ") for label in labels), family["id"])

    def test_frontiermath_versions_sit_in_one_family_with_their_dates(self):
        frontier = self.families["frontiermath"]
        for rid in ("B0217", "B0455", "B0215"):
            self.assertEqual(self.records[rid][0], "frontiermath", rid)
        v2 = frontier["versions"][0]["released"]
        self.assertEqual((v2["date"], v2["precision"], v2["dateStatus"]), ("2026-06-12", "day", "confirmed"))
        unplaced = {u["label"]: u for u in frontier["unplacedVersions"]}
        self.assertEqual(set(unplaced), {"v1 (original)", "v3", "v4"})
        v1 = unplaced["v1 (original)"]["released"]
        self.assertEqual((v1["date"], v1["precision"], v1["dateStatus"]), ("2024-11", "month", "confirmed"))
        self.assertEqual(v1["dayCandidates"], ["2024-11-07", "2024-11-08"])
        for label in ("v3", "v4"):
            self.assertIsNone(unplaced[label].get("released"), label)
            self.assertEqual(unplaced[label]["existence"], "unknown", label)
        open_problems = next(t for t in frontier["tracks"] if t["id"] == "open-problems")["released"]
        self.assertEqual(open_problems["dateStatus"], "disputed")
        self.assertEqual([c["date"] for c in open_problems["candidates"]], ["2026-01-27", "2026-07"])

    def test_the_rule_reproduces_the_curated_families(self):
        builder = load_builder()
        curator = json.loads(CURATOR.read_text())
        overridden = set(curator["records"])
        for record in self.atlas["benchmarks"]:
            if record["id"] in overridden:
                continue
            with self.subTest(record=record["id"]):
                info = builder.derive(record["name"], curator["aliases"], curator["aliasLabels"])
                self.assertEqual(info["family"], self.records[record["id"]][0])

    def test_check_is_clean(self):
        builder = load_builder()
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = builder.main(["--check"])
        self.assertEqual(code, 0, stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
