"""The two-observation state machine, the circuit breaker, the seed and the run (SPEC §6.4, §7.4).

Everything runs on in-memory fixtures or a temporary copy of data/availability; no network.
"""

import copy
import importlib.util
import json
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from backend import availability as av

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("check_api_availability", ROOT / "scripts/check-api-availability.py")
cav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cav)

T0 = datetime(2026, 11, 1, 0, 23, tzinfo=timezone.utc)
SOURCE = "acme-models"


def identity(key, api_id, *, provider="Acme", sources=(SOURCE,), sku="api", platform=av.FIRST_PARTY):
    return {"key": key, "provider": provider, "platform": platform, "skuKind": sku, "catalogModelId": None,
            "ledgerId": f"ledger:{key}", "apiIds": [{"id": api_id, "aliasOf": None}], "sourceIds": list(sources)}


def row(ident, status="available", **fields):
    base = {"key": ident["key"], "modelId": ident["ledgerId"], "provider": ident["provider"], "platform": ident["platform"],
            "skuKind": ident["skuKind"], "apiIds": [a["id"] for a in ident["apiIds"]], "status": status, "providerState": None,
            "deprecatedAt": None, "retirementDate": None, "retirementDateKind": "none", "retirementNotBefore": None,
            "lastSupportedDate": None, "replacement": None, "routesTo": None, "conflict": None, "statusSince": None,
            "origin": "history-confirmed", "evidence": [{"sourceId": "history:x", "url": "https://acme.example/docs", "sha256": "0" * 64, "snippet": "seed"}],
            "history": []}
    base.update(fields)
    return base


def world(n=4, statuses=None):
    identities = [identity(f"acme:m{i}", f"m-{i}") for i in range(n)]
    statuses = statuses or ["available"] * n
    models = {"schemaVersion": 1, "builtAt": "2026-10-22T00:00:00Z", "models": [row(i, s) for i, s in zip(identities, statuses)], "recentChanges": []}
    return identities, models


def result(listed=(), lifecycle=(), ok=True, role="models-list", source=SOURCE, sha="a" * 64):
    observations = [{"sourceId": source, "platform": av.FIRST_PARTY, "apiId": api_id, "kind": "presence", "status": "available",
                     "providerState": None, "deprecatedAt": None, "retirementDate": None, "retirementDateKind": None,
                     "retirementNotBefore": None, "lastSupportedDate": None, "replacement": None, "routesTo": None,
                     "snippet": f"`{api_id}`", "locator": "presence"} for api_id in listed]
    for api_id, fields in lifecycle:
        observations.append({"sourceId": source, "platform": av.FIRST_PARTY, "apiId": api_id, "kind": "lifecycle",
                             "providerState": None, "deprecatedAt": None, "retirementDate": None, "retirementDateKind": None,
                             "retirementNotBefore": None, "lastSupportedDate": None, "replacement": None, "routesTo": None,
                             "snippet": f"| {api_id} | {fields.get('status')} |", "locator": "table", **fields})
    return {source: {"sourceId": source, "ok": ok, "role": role, "misses": True, "observations": observations if ok else [],
                     "document": {"url": "https://acme.example/models", "sha256": sha}, "adapter": "presence", "adapterVersion": 1}}


class Machine:
    """Runs reconcile() run after run the way the scheduled job does, carrying pending state."""

    def __init__(self, identities, models):
        self.identities, self.models, self.pending, self.runs = identities, models, {}, 0
        self.confirmed, self.issues = [], []

    def run(self, results, at, **options):
        self.runs += 1
        out = av.reconcile(self.models, self.identities, results, self.pending, run_id=f"r{self.runs}", now=at, **options)
        self.issues += out["issues"]
        self.pending = out["pending"]
        av.apply_confirmed(out["models"], out["confirmed"], run_at=out["runAt"])
        self.models = out["models"]
        self.confirmed += out["confirmed"]
        return out

    def status(self, key):
        return next(r for r in self.models["models"] if r["key"] == key)["status"]


class TwoObservationTests(unittest.TestCase):
    def test_hit_miss_miss_unlists_only_on_the_second_miss(self):
        ids, models = world()
        machine = Machine(ids, models)
        everything = [f"m-{i}" for i in range(4)]
        machine.run(result(listed=everything), T0)
        self.assertEqual(machine.status("acme:m0"), "available")
        machine.run(result(listed=everything[1:]), T0 + timedelta(hours=6))
        self.assertEqual(machine.status("acme:m0"), "available")
        self.assertIn("acme:m0|acme-models", machine.pending)
        machine.run(result(listed=everything[1:]), T0 + timedelta(hours=12))
        row = next(r for r in machine.models["models"] if r["key"] == "acme:m0")
        self.assertEqual(row["status"], "unlisted")
        # The status dates from the first of the two observations; no retirement date is invented.
        self.assertEqual(row["statusSince"], av.now_iso(T0 + timedelta(hours=6)))
        self.assertIsNone(row["retirementDate"])
        self.assertIsNone(row["lastSupportedDate"])
        self.assertEqual(row["history"][-1]["runIds"], ["r2", "r3"])

    def test_two_misses_closer_than_five_hours_wait(self):
        ids, models = world()
        machine = Machine(ids, models)
        listed = ["m-1", "m-2", "m-3"]
        machine.run(result(listed=listed), T0)
        machine.run(result(listed=listed), T0 + timedelta(hours=4, minutes=59))
        self.assertEqual(machine.status("acme:m0"), "available")
        machine.run(result(listed=listed), T0 + timedelta(hours=5))
        self.assertEqual(machine.status("acme:m0"), "unlisted")

    def test_a_failure_is_never_a_miss_and_never_touches_pending(self):
        ids, models = world()
        machine = Machine(ids, models)
        machine.run(result(listed=["m-0", "m-1", "m-2", "m-3"]), T0)
        machine.run(result(ok=False), T0 + timedelta(hours=6))
        self.assertEqual(machine.pending, {})
        machine.run(result(listed=["m-1", "m-2", "m-3"]), T0 + timedelta(hours=12))
        self.assertEqual(machine.status("acme:m0"), "available")
        before = copy.deepcopy(machine.pending)
        machine.run(result(ok=False), T0 + timedelta(hours=18))
        self.assertEqual(machine.pending, before)
        self.assertEqual(machine.status("acme:m0"), "available")

    def test_a_hit_clears_a_pending_unlisted(self):
        ids, models = world()
        machine = Machine(ids, models)
        machine.run(result(listed=["m-1", "m-2", "m-3"]), T0)
        machine.run(result(listed=["m-0", "m-1", "m-2", "m-3"]), T0 + timedelta(hours=6))
        self.assertEqual(machine.pending, {})
        machine.run(result(listed=["m-1", "m-2", "m-3"]), T0 + timedelta(hours=12))
        self.assertEqual(machine.status("acme:m0"), "available")

    def test_explicit_retirement_needs_two_sightings(self):
        ids, models = world()
        machine = Machine(ids, models)
        retired = ("m-2", {"status": "retired", "retirementDate": "2026-10-30", "retirementDateKind": "exact", "providerState": "Retired"})
        machine.run(result(lifecycle=[retired], role="lifecycle"), T0)
        self.assertEqual(machine.status("acme:m2"), "available")
        machine.run(result(lifecycle=[retired], role="lifecycle"), T0 + timedelta(hours=6))
        row = next(r for r in machine.models["models"] if r["key"] == "acme:m2")
        self.assertEqual((row["status"], row["retirementDate"], row["origin"]), ("retired", "2026-10-30", "monitor"))
        self.assertEqual(row["evidence"][0]["sourceId"], SOURCE)
        self.assertEqual(machine.models["recentChanges"][0]["to"], "retired")

    def test_a_disagreeing_run_replaces_the_pending_observation(self):
        ids, models = world()
        machine = Machine(ids, models)
        deprecated = ("m-1", {"status": "deprecated", "retirementDate": "2027-01-31", "retirementDateKind": "exact"})
        later = ("m-1", {"status": "deprecated", "retirementDate": "2027-02-28", "retirementDateKind": "exact"})
        machine.run(result(lifecycle=[deprecated], role="lifecycle"), T0)
        machine.run(result(lifecycle=[later], role="lifecycle"), T0 + timedelta(hours=6))
        self.assertEqual(machine.status("acme:m1"), "available")
        machine.run(result(lifecycle=[later], role="lifecycle"), T0 + timedelta(hours=12))
        row = next(r for r in machine.models["models"] if r["key"] == "acme:m1")
        self.assertEqual((row["status"], row["retirementDate"]), ("deprecated", "2027-02-28"))

    def test_lost_cache_delays_and_never_applies_early(self):
        ids, models = world()
        machine = Machine(ids, models)
        listed = ["m-1", "m-2", "m-3"]
        machine.run(result(listed=listed), T0)
        machine.pending = {}  # actions/cache restored nothing
        machine.run(result(listed=listed), T0 + timedelta(hours=6))
        self.assertEqual(machine.status("acme:m0"), "available")
        machine.run(result(listed=listed), T0 + timedelta(hours=12))
        self.assertEqual(machine.status("acme:m0"), "unlisted")

    def test_rows_are_never_removed(self):
        ids, models = world()
        machine = Machine(ids, models)
        for hours in (0, 6, 12, 18):
            machine.run(result(listed=[]), T0 + timedelta(hours=hours), allow_reversal=set())
        self.assertEqual([r["key"] for r in machine.models["models"]], [i["key"] for i in ids])

    def test_a_passed_not_before_date_changes_nothing(self):
        ident = identity("acme:haiku", "haiku-1")
        models = {"schemaVersion": 1, "builtAt": "x", "recentChanges": [],
                  "models": [row(ident, "available", retirementDateKind="not-before", retirementNotBefore="2026-10-15", providerState="Active")]}
        machine = Machine([ident], models)
        active = ("haiku-1", {"status": "available", "providerState": "Active", "retirementDateKind": "not-before", "retirementNotBefore": "2026-10-15"})
        for hours in (0, 6, 12):
            machine.run(result(lifecycle=[active], role="lifecycle"), T0 + timedelta(hours=hours))
        self.assertEqual(machine.status("acme:haiku"), "available")
        self.assertEqual(machine.pending, {})
        self.assertEqual(machine.confirmed, [])

    def test_a_source_that_prints_no_date_never_erases_one(self):
        ident = identity("acme:old", "old-1")
        models = {"schemaVersion": 1, "builtAt": "x", "recentChanges": [],
                  "models": [row(ident, "retired", retirementDate="2026-09-10", retirementDateKind="exact")]}
        machine = Machine([ident], models)
        dateless = ("old-1", {"status": "retired", "routesTo": None})
        for hours in (0, 6):
            machine.run(result(lifecycle=[dateless], role="lifecycle"), T0 + timedelta(hours=hours))
        retained = machine.models["models"][0]
        self.assertEqual((retained["retirementDate"], retained["retirementDateKind"]), ("2026-09-10", "exact"))
        self.assertEqual(machine.confirmed, [])

    def test_an_id_printed_outside_the_list_is_never_missed(self):
        # MiniMax names its free music APIs only in a notice. The page prints the id, so it is not
        # absent: no miss is counted, and a mention clears a pending miss the way a hit does.
        ids, models = world(statuses=["deprecated", "available", "available", "available"])
        machine = Machine(ids, models)
        mention = result(listed=["m-1", "m-2", "m-3"])
        mention[SOURCE]["mentioned"] = {"m-0"}
        for hours in (0, 6, 12):
            machine.run(mention, T0 + timedelta(hours=hours))
        self.assertEqual((machine.status("acme:m0"), machine.pending), ("deprecated", {}))
        machine.run(result(listed=["m-1", "m-2", "m-3"]), T0 + timedelta(hours=18))
        self.assertIn("acme:m0|acme-models", machine.pending)
        machine.run(mention, T0 + timedelta(hours=24))
        self.assertEqual(machine.pending, {})
        machine.run(result(listed=["m-1", "m-2", "m-3"]), T0 + timedelta(hours=30))
        self.assertEqual(machine.status("acme:m0"), "deprecated")

    def test_a_miss_never_claims_the_page_listed_the_id_before(self):
        # The monitor keeps no record of past sightings per source, so the evidence says only what
        # this fetch shows.
        ids, models = world()
        machine = Machine(ids, models)
        for hours in (0, 6):
            machine.run(result(listed=["m-1", "m-2", "m-3"]), T0 + timedelta(hours=hours))
        row = next(r for r in machine.models["models"] if r["key"] == "acme:m0")
        self.assertEqual(row["status"], "unlisted")
        self.assertEqual(row["evidence"][0]["snippet"], "The id is not printed anywhere on this page.")
        self.assertNotIn("before", json.dumps(row["evidence"]))

    def test_presence_never_contradicts_an_explicit_status(self):
        ids, models = world(statuses=["deprecated", "available", "available", "available"])
        machine = Machine(ids, models)
        for hours in (0, 6, 12):
            machine.run(result(listed=["m-0", "m-1", "m-2", "m-3"]), T0 + timedelta(hours=hours))
        self.assertEqual(machine.status("acme:m0"), "deprecated")


class ReversalTests(unittest.TestCase):
    def setUp(self):
        self.ids, self.models = world(statuses=["retired", "available", "available", "available"])
        self.back = ("m-0", {"status": "available", "providerState": "Active"})

    def test_leaving_retired_needs_allow_reversal(self):
        machine = Machine(self.ids, self.models)
        machine.run(result(lifecycle=[self.back], role="lifecycle"), T0)
        machine.run(result(lifecycle=[self.back], role="lifecycle"), T0 + timedelta(hours=6))
        self.assertEqual(machine.status("acme:m0"), "retired")
        self.assertIn("acme:m0|acme-models", machine.pending)
        self.assertEqual(machine.issues[-1]["title"], "availability-reinstate-review")
        machine.run(result(lifecycle=[self.back], role="lifecycle"), T0 + timedelta(hours=12), allow_reversal={"acme:m0"})
        self.assertEqual(machine.status("acme:m0"), "available")


class CircuitBreakerTests(unittest.TestCase):
    def changes(self, count, provider_size, provider="Acme"):
        ids = [identity(f"acme:m{i}", f"m-{i}", provider=provider) for i in range(provider_size)]
        confirmed = [{"key": f"acme:m{i}", "from": "available", "to": "unlisted"} for i in range(count)]
        return confirmed, ids

    def test_trips_above_thirty_percent_of_a_provider(self):
        confirmed, ids = self.changes(4, 13)  # 30.8%
        self.assertEqual(av.circuit_breaker(confirmed, ids)[0]["provider"], "Acme")
        confirmed, ids = self.changes(3, 10)  # exactly 30%
        self.assertEqual(av.circuit_breaker(confirmed, ids), [])

    def test_one_ordinary_retirement_at_a_small_provider_passes(self):
        confirmed, ids = self.changes(1, 3)
        self.assertEqual(av.circuit_breaker(confirmed, ids), [])

    def test_more_than_ten_overall_trips(self):
        ids = [identity(f"p{p}:m{i}", f"m-{p}-{i}", provider=f"P{p}") for p in range(6) for i in range(10)]
        confirmed = [{"key": f"p{p}:m{i}", "from": "available", "to": "deprecated"} for p in range(6) for i in range(2)]
        self.assertEqual(av.circuit_breaker(confirmed, ids)[0]["provider"], "all")

    def test_allow_mass_change_lets_one_provider_through(self):
        confirmed, ids = self.changes(4, 4)
        self.assertEqual(av.circuit_breaker(confirmed, ids, allow_mass_change={"Acme"}), [])

    def test_the_breaker_issue_never_lists_a_status_as_changing_to_itself(self):
        rows = {"acme:a": {"providerState": None}, "acme:b": {"providerState": None}}
        proposed = [{"key": "acme:a", "from": "available", "to": "deprecated", "changes": {"status": "deprecated"},
                     "sourceId": SOURCE, "runIds": ["r1", "r2"]},
                    {"key": "acme:b", "from": "deprecated", "to": "deprecated", "changes": {"providerState": "Discontinued"},
                     "sourceId": SOURCE, "runIds": ["r1", "r2"]}]
        body = cav.breaker_lines(proposed, rows)
        self.assertIn("- acme:a: available -> deprecated", body)
        self.assertNotIn("deprecated -> deprecated", body)
        self.assertIn("- acme:b (deprecated): providerState None -> 'Discontinued'", body)

    def test_an_emptied_list_trips_the_breaker_and_writes_nothing(self):
        ids, models = world()
        machine = Machine(ids, models)
        out = None
        for hours in (0, 6):
            out = av.reconcile(machine.models, ids, result(listed=[]), machine.pending, run_id=f"r{hours}", now=T0 + timedelta(hours=hours))
            machine.pending = out["pending"]
        self.assertEqual(len(out["confirmed"]), 4)
        self.assertEqual(av.circuit_breaker(out["confirmed"], ids)[0]["changes"], 4)


SECTION = "<html><body><h2>Models</h2><p>{}</p></body></html>"


class RunTests(unittest.TestCase):
    """run() on a temporary copy of a tiny data/availability, with a fake fetch."""

    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        target = self.root / "data/availability"
        target.mkdir(parents=True)
        ids, models = world()
        for i in ids:
            i["sourceIds"] = ["acme-models"]
        sources = [{"id": "acme-models", "provider": "Acme", "platform": av.FIRST_PARTY, "role": "models-list", "url": "https://acme.example/models",
                    "fallbackUrls": [], "adapter": "presence", "adapterVersion": 1, "allowHosts": ["acme.example"], "enabled": True, "misses": True}]
        (target / "sources.json").write_text(json.dumps({"sources": sources}))
        (target / "identities.json").write_text(json.dumps({"identities": ids}))
        (target / "models.json").write_text(av.dump_models(models))
        (target / "status.json").write_text(av.dump_rows_json(av.derive_status(models), "rows"))
        (target / "checks.json").write_text(av.dump_json({"runAt": None, "sources": {}}))
        (target / "discovered.json").write_text(av.dump_json({"discovered": []}))
        (target / "history.jsonl").write_text("")
        self.listed = ["m-0", "m-1", "m-2", "m-3"]
        self.state = self.root / "state"

    def fetch(self, url, hosts, conditional=None):
        return {"body": SECTION.format(" ".join(f"<code>{i}</code>" for i in self.listed)).encode(), "finalUrl": url,
                "httpStatus": 200, "contentType": "text/html", "etag": '"v1"', "lastModified": ""}

    def run_at(self, hours, **options):
        return cav.run(self.root, run_id=f"run{hours}", now=T0 + timedelta(hours=hours), fetch=self.fetch, state_dir=self.state, **options)

    def test_a_quiet_run_changes_only_checks_json(self):
        target = self.root / "data/availability"
        before = {name: (target / name).read_bytes() for name in ("models.json", "status.json", "history.jsonl", "discovered.json")}
        checks_before = (target / "checks.json").read_bytes()
        self.run_at(0)
        self.run_at(6)
        self.assertEqual({name: (target / name).read_bytes() for name in before}, before)
        self.assertNotEqual((target / "checks.json").read_bytes(), checks_before)
        checks = json.loads((target / "checks.json").read_text())
        self.assertEqual(checks["sources"]["acme-models"]["status"], "ok")

    def test_confirmed_transition_is_written_with_history_and_raw(self):
        self.run_at(0)
        self.listed = ["m-1", "m-2", "m-3"]
        self.run_at(6)
        self.run_at(12)
        target = self.root / "data/availability"
        rows = {r["key"]: r for r in json.loads((target / "models.json").read_text())["models"]}
        self.assertEqual(rows["acme:m0"]["status"], "unlisted")
        line = json.loads((target / "history.jsonl").read_text().splitlines()[-1])
        self.assertEqual((line["from"], line["to"], line["runIds"]), ("available", "unlisted", ["run6", "run12"]))
        raw = rows["acme:m0"]["evidence"][0]["rawPath"]
        self.assertTrue((self.root / raw).is_file())
        self.assertIn("m-0 · available → unlisted", (self.state / "run/transitions.txt").read_text())

    def test_dry_run_writes_neither_data_nor_pending(self):
        target = self.root / "data/availability"
        before = {p.name: p.read_bytes() for p in target.iterdir()}
        self.listed = ["m-1", "m-2", "m-3"]
        self.run_at(0, dry_run=True)
        self.assertEqual({p.name: p.read_bytes() for p in target.iterdir()}, before)
        self.assertFalse((self.state / "pending.json").exists())

    def test_two_failures_open_the_source_broken_issue(self):
        def failing(url, hosts, conditional=None):
            raise ValueError("Source returned HTTP 503")
        cav.run(self.root, run_id="f1", now=T0, fetch=failing, state_dir=self.state)
        summary = cav.run(self.root, run_id="f2", now=T0 + timedelta(hours=6), fetch=failing, state_dir=self.state)
        self.assertEqual([i["title"] for i in summary["issues"]], ["availability-source-broken: acme-models"])
        checks = json.loads((self.root / "data/availability/checks.json").read_text())["sources"]["acme-models"]
        self.assertEqual((checks["status"], checks["consecutiveFailures"]), ("error", 2))

    def test_the_breaker_writes_nothing_and_keeps_pending(self):
        self.run_at(0)
        self.listed = ["m-x"]  # a redesign: the known ids are gone, one stray id remains
        self.state.mkdir(exist_ok=True)
        # require_hits would call this page a failure; widen the guard to reach the breaker.
        with mock.patch.object(av, "require_hits", lambda hits, ctx, **kw: None):
            self.run_at(6)
            models_before = (self.root / "data/availability/models.json").read_bytes()
            summary = self.run_at(12)
        self.assertTrue(summary["tripped"])
        self.assertEqual((self.root / "data/availability/models.json").read_bytes(), models_before)
        pending = json.loads((self.state / "pending.json").read_text())
        self.assertEqual(len(pending), 4)
        self.assertTrue(any(i["title"] == "availability-circuit-breaker: Acme" for i in summary["issues"]))


def two_sources(world_ids, *, deprecations="acme-deprecations", models_list=SOURCE):
    for ident in world_ids:
        ident["sourceIds"] = [deprecations, models_list]
    return world_ids


def merged(*parts):
    out = {}
    for part in parts:
        out.update(part)
    return out


class SameRunTests(unittest.TestCase):
    """Several sources speaking about one row in one run, and a commit that never landed."""

    RETIRED = ("m-0", {"status": "retired", "retirementDate": "2026-11-01", "retirementDateKind": "exact", "providerState": "Retired"})

    def test_a_retirement_and_a_miss_confirmed_together_end_retired(self):
        ids, models = world()
        two_sources(ids)
        machine = Machine(ids, models)
        runs = lambda: merged(result(lifecycle=[self.RETIRED], role="lifecycle", source="acme-deprecations"),
                              result(listed=["m-1", "m-2", "m-3"]))
        machine.run(runs(), T0)
        out = machine.run(runs(), T0 + timedelta(hours=6))
        self.assertEqual([(c["key"], c["to"], c["sourceId"]) for c in out["confirmed"]], [("acme:m0", "retired", "acme-deprecations")])
        row = next(r for r in machine.models["models"] if r["key"] == "acme:m0")
        # The explicit statement wins; the miss neither overwrites it nor walks it out of retired.
        self.assertEqual((row["status"], row["retirementDate"]), ("retired", "2026-11-01"))
        self.assertEqual([(h["from"], h["to"]) for h in row["history"]], [("available", "retired")])
        self.assertNotIn("acme:m0|acme-models", out["pending"])
        # One model, counted once: one retirement at a four-model provider is news, not a redesign.
        self.assertEqual(av.circuit_breaker(out["confirmed"], ids), [])

    def test_the_breaker_counts_a_model_once_however_many_sources_confirm_it(self):
        ids, _ = world()
        change = lambda source: {"key": "acme:m0", "from": "available", "to": "retired", "sourceId": source}
        self.assertEqual(av.circuit_breaker([change("a"), change("b")], ids), [])

    def test_two_statements_that_disagree_apply_neither_and_ask(self):
        ids, models = world()
        two_sources(ids, models_list="acme-lifecycle-2")
        machine = Machine(ids, models)
        deprecated = ("m-0", {"status": "deprecated", "retirementDate": "2027-01-31", "retirementDateKind": "exact"})
        runs = lambda: merged(result(lifecycle=[self.RETIRED], role="lifecycle", source="acme-deprecations"),
                              result(lifecycle=[deprecated], role="lifecycle", source="acme-lifecycle-2"))
        machine.run(runs(), T0)
        out = machine.run(runs(), T0 + timedelta(hours=6))
        self.assertEqual(out["confirmed"], [])
        self.assertEqual(machine.status("acme:m0"), "available")
        self.assertTrue(any(i["title"] == "availability-sources-disagree: acme:m0" for i in out["issues"]))
        self.assertIn("acme:m0|acme-deprecations", out["pending"])

    def test_a_change_whose_commit_never_landed_is_confirmed_again(self):
        # The workflow saves the cache even when a later step fails and skips the commit. The
        # confirmed entry stays pending until the committed row says the same thing.
        ids, models = world()
        retired = ("m-2", {"status": "retired", "retirementDate": "2026-10-30", "retirementDateKind": "exact"})
        lifecycle = lambda: result(lifecycle=[retired], role="lifecycle")
        first = av.reconcile(models, ids, lifecycle(), {}, run_id="r1", now=T0)
        second = av.reconcile(models, ids, lifecycle(), first["pending"], run_id="r2", now=T0 + timedelta(hours=6))
        self.assertEqual(len(second["confirmed"]), 1)
        self.assertIn("acme:m2|acme-models", second["pending"])
        # The commit step never ran: the committed rows are still `models`.
        third = av.reconcile(models, ids, lifecycle(), second["pending"], run_id="r3", now=T0 + timedelta(hours=12))
        self.assertEqual([(c["key"], c["runIds"]) for c in third["confirmed"]], [("acme:m2", ["r1", "r3"])])
        av.apply_confirmed(third["models"], third["confirmed"], run_at=third["runAt"])
        # This time it landed: the next run finds the row already retired and lets the entry go.
        fourth = av.reconcile(third["models"], ids, lifecycle(), third["pending"], run_id="r4", now=T0 + timedelta(hours=18))
        self.assertEqual((fourth["confirmed"], fourth["pending"]), ([], {}))

    def test_an_identity_whose_id_is_a_note_is_never_missed(self):
        ident = identity("acme:note", "(Acme 1 - id not seen)")
        models = {"schemaVersion": 1, "builtAt": "x", "recentChanges": [], "models": [row(ident, "deprecated")]}
        machine = Machine([ident], models)
        for hours in (0, 6, 12):
            machine.run(result(listed=[]), T0 + timedelta(hours=hours))
        self.assertEqual(machine.status("acme:note"), "deprecated")
        self.assertEqual(machine.pending, {})


SEED_DATE = "2026-10-22"
SEED_NOW = datetime(2026, 10, 22, 2, 0, tzinfo=timezone.utc)


class SeedTests(unittest.TestCase):
    """Acceptance 2 on the seed itself, built in memory from data/history/lifecycle.json.

    The workflow runs these tests after the monitor has rewritten data/availability, so they must
    never assert today's committed status of a row: the first real change the monitor confirms
    (say, Haiku 4.5 deprecated) would fail them, fail the job and skip the commit for good.
    """

    @classmethod
    def setUpClass(cls):
        _, identities, models, cls.lines, cls.build_date, _ = cav.build_seed(ROOT, today=SEED_DATE, now=SEED_NOW)
        cls.models = models
        cls.rows = {r["key"]: r for r in models["models"]}
        cls.identities = identities
        cls.lifecycle = json.loads((ROOT / "data/history/lifecycle.json").read_text())["lifecycle"]

    def test_every_score_identity_and_ledger_only_identity_has_a_row(self):
        catalog = set(cav.catalog_models(ROOT))
        self.assertEqual({r["catalogModelId"] for r in self.rows.values() if r.get("catalogModelId") and r["platform"] == av.FIRST_PARTY}, catalog)
        ledger_only = [i for i in self.identities if i.get("ledgerId") and not i.get("catalogModelId")]
        self.assertTrue(ledger_only)
        self.assertTrue(all(i["key"] in self.rows for i in ledger_only))

    def test_the_thirteen_configurations_are_not_applicable(self):
        configurations = [r for r in self.rows.values() if r["skuKind"] not in av.CALLABLE_SKUS]
        self.assertEqual(len(configurations), 13)
        self.assertTrue(all(r["status"] == "not-applicable" for r in configurations))
        self.assertEqual({r["status"] for r in self.rows.values() if r["skuKind"] in av.CALLABLE_SKUS} & {"not-applicable"}, set())

    def test_claude_3_haiku_and_haiku_4_5(self):
        haiku3 = self.rows["anthropic:claude-3-haiku-20240307"]
        self.assertEqual((haiku3["status"], haiku3["retirementDate"], haiku3["retirementDateKind"]), ("retired", "2026-04-20", "exact"))
        self.assertTrue(any("platform.claude.com/docs/en/about-claude/model-deprecations" in e["url"] for e in haiku3["evidence"]))
        self.assertIsNone(haiku3.get("catalogModelId"))
        haiku45 = self.rows["anthropic:claude-haiku-4-5"]
        self.assertEqual(haiku45["status"], "available")
        self.assertTrue(haiku45.get("retirementNotBefore"))
        self.assertIsNone(haiku45.get("retirementDate"))

    def expected_status(self, record):
        """§7.4, written out again here so the test does not trust the seed's own helper."""
        state = (record.get("providerState") or "").lower()
        if record.get("retirementDateKind") == "exact" and record.get("retirementDate"):
            return "retired" if record["retirementDate"] <= self.build_date else "deprecated"
        if state.startswith(("retired", "shut down")):
            return "retired"
        if record.get("deprecationDate") or state.startswith(("deprecat", "discontinu", "scheduled retirement")):
            return "deprecated"
        if state.startswith(("active", "legacy", "available", "superseded")):
            return "available"
        return None

    def record_ids(self, record):
        return [av.fold(i) for i in av.lifecycle_api_ids(record.get("apiId") or "")[0]]

    def row_for(self, record):
        platform = record.get("platform") or av.FIRST_PARTY
        ids = set(self.record_ids(record))
        for i in self.identities:
            if i["platform"] == platform and any(av.fold(a["id"]) in ids for a in i["apiIds"]):
                if platform != av.FIRST_PARTY or i["provider"] == record["provider"]:
                    return self.rows[i["key"]]
        return None

    def test_history_rows_drive_status(self):
        checked = 0
        for record in self.lifecycle:
            if not self.record_ids(record):
                continue
            target = self.row_for(record)
            self.assertIsNotNone(target, record["apiId"])
            same_identity = [r for r in self.lifecycle if self.record_ids(r) and self.row_for(r) is target]
            if record["check"] == "unverified" and not any(r["check"] == "confirmed" and self.expected_status(r) for r in same_identity):
                self.assertEqual((target["status"], target["origin"]), ("unknown", "history-unverified"), record["apiId"])
                self.assertIsNone(target.get("retirementDate"))
                checked += 1
            if record["check"] == "confirmed" and target["origin"] == "history-confirmed" and self.expected_status(record):
                # The first history entry is the record the status came from.
                primary = next(e["ref"] for e in target["evidence"] if e.get("ref"))
                if primary == record["ref"]:
                    self.assertEqual(target["status"], self.expected_status(record), record["apiId"])
                    checked += 1
        self.assertGreater(checked, 100)

    def test_a_note_or_a_set_in_place_of_an_api_id_never_becomes_one(self):
        # "(Llama 4 Scout - id not seen)" or "gpt-audio (variants)" can never be found on a page,
        # so a models-list source would mark the row "no longer listed" on its second check.
        for identity in self.identities:
            for api in identity["apiIds"]:
                self.assertTrue(av.is_api_id(api["id"]), (identity["key"], api["id"]))
        self.assertEqual(av.lifecycle_api_ids("speech-2.6-hd / speech-02-hd")[0], ["speech-2.6-hd", "speech-02-hd"])
        self.assertEqual(av.lifecycle_api_ids("gpt-audio (variants)"), ([], ["gpt-audio"], []))
        self.assertEqual(av.lifecycle_api_ids("(Llama 4 Scout - id not seen)")[0], [])

    def test_the_id_rule_agrees_with_the_release_ledger(self):
        spec = importlib.util.spec_from_file_location("build_release_ledger", ROOT / "scripts/build-release-ledger.py")
        ledger_script = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(ledger_script)
        for record in self.lifecycle:
            self.assertEqual(av.lifecycle_api_ids(record.get("apiId") or ""), ledger_script.lifecycle_ids(record.get("apiId") or ""), record.get("apiId"))

    def test_every_ledger_id_is_the_model_that_holds_the_api_id(self):
        ledger = json.loads((ROOT / "data/releases/ledger.json").read_text())["models"]
        holder = {(m["provider"], av.fold(a)): m["id"] for m in ledger for a in m.get("apiIds", [])}
        held = {}
        for identity in self.identities:
            if identity["platform"] != av.FIRST_PARTY or not identity.get("ledgerId"):
                continue
            for api in identity["apiIds"]:
                owner = holder.get((identity["provider"], av.fold(api["id"])))
                if owner:
                    held.setdefault(identity["ledgerId"], set()).add(owner)
                    self.assertEqual(identity["ledgerId"], owner, (identity["key"], api["id"]))
        self.assertTrue(held)

    def test_no_api_id_is_held_by_two_identities(self):
        seen = {}
        for identity in self.identities:
            for api in identity["apiIds"]:
                key = (identity["platform"], av.fold(api["id"]))
                self.assertNotIn(key, seen, f"{api['id']} in {identity['key']} and {seen.get(key)}")
                seen[key] = identity["key"]

    def test_platform_rows_never_speak_for_the_maker(self):
        for r in self.rows.values():
            if r["platform"] != av.FIRST_PARTY:
                self.assertIn(r["provider"], ("Thinking Machines Lab", "Google"))
                self.assertNotEqual(r["key"].split(":")[0], av.FIRST_PARTY)
        kimi = self.rows["tinker:kimi-k2.5"]
        self.assertEqual((kimi["provider"], kimi["modelMaker"], kimi["platform"]), ("Thinking Machines Lab", "Moonshot AI", "tinker"))

    def test_api_lifecycle_notes_migrated(self):
        migrated = [r for r in self.rows.values() if r.get("migratedFrom")]
        self.assertEqual(len(migrated), 5)
        self.assertEqual(self.rows["deepseek:deepseek-v4-flash-0731"]["routesTo"], "DeepSeek-V4.1-Flash")
        self.assertTrue(self.rows["deepseek:deepseek-v4-pro-0813"]["conflict"]["sources"])
        self.assertTrue(self.rows["deepseek:deepseek-v4-pro"]["conflict"])

    def test_the_seed_step_opens_each_row_history(self):
        for r in self.rows.values():
            if r["status"] == "unknown":
                self.assertEqual(r["history"], [], r["key"])
                continue
            self.assertEqual(r["history"][0]["runIds"], ["seed", "seed"], r["key"])
            self.assertEqual((r["history"][0]["from"], r["history"][0]["to"]), ("unknown", r["status"]))
        never = [r for r in self.rows.values() if r["status"] == "unknown" and r["origin"] != "history-unverified"]
        self.assertTrue(never)
        # A row no source has spoken about is not the monitor's: it has no evidence to show.
        self.assertTrue(all(r["origin"] == "unchecked" and not r["evidence"] for r in never))

    def test_cited_links_lose_the_citer_session(self):
        text = json.dumps(self.models)
        self.assertNotIn("authuser=", text)
        self.assertEqual(av.clean_url("https://ai.google.dev/gemini-api/docs/changelog?authuser=6"), "https://ai.google.dev/gemini-api/docs/changelog")
        self.assertEqual(av.clean_url("https://x.example/a?b=1&utm_source=z"), "https://x.example/a?b=1")


class CommittedDataTests(unittest.TestCase):
    """The committed data, whatever the monitor has done to it since the seed."""

    @classmethod
    def setUpClass(cls):
        cls.models = json.loads((ROOT / "data/availability/models.json").read_text())
        cls.rows = {r["key"]: r for r in cls.models["models"]}
        cls.identities = json.loads((ROOT / "data/availability/identities.json").read_text())["identities"]

    def test_every_identity_has_exactly_one_row(self):
        self.assertEqual([i["key"] for i in self.identities], [r["key"] for r in self.models["models"]])

    def test_a_seed_row_the_monitor_has_not_touched_still_says_what_the_seed_says(self):
        _, _, seeded, _, _, _ = cav.build_seed(ROOT, today=self.models["seededAt"][:10], now=SEED_NOW)
        for row in seeded["models"]:
            committed = self.rows.get(row["key"])
            self.assertIsNotNone(committed, row["key"])
            if committed["origin"] == "monitor":
                continue  # the monitor has confirmed a change, with its own evidence
            self.assertEqual(committed["status"], row["status"], row["key"])

    def test_committed_data_passes_every_invariant(self):
        self.assertEqual(cav.check(ROOT), [])

    def test_check_catches_a_removed_row_and_a_bad_derivation(self):
        head = copy.deepcopy(self.models)
        head["models"].append({**head["models"][0], "key": "acme:gone"})
        with mock.patch.object(cav, "head_models", return_value=head):
            self.assertTrue(any(e.startswith("1:") for e in cav.check(ROOT)))

    def test_check_rejects_a_note_in_place_of_an_api_id(self):
        broken = copy.deepcopy(self.identities)
        broken[-1]["apiIds"].append({"id": "(Llama 4 Scout - id not seen)", "aliasOf": None})
        original = cav.read_json

        def read(path, default=None):
            if Path(path).name == "identities.json":
                return {"identities": broken}
            return original(path, default)

        with mock.patch.object(cav, "read_json", side_effect=read):
            self.assertTrue(any("not an API id" in e for e in cav.check(ROOT)))

    def test_status_json_round_trips(self):
        status = json.loads((ROOT / "data/availability/status.json").read_text())
        for compact, whole in zip(av.expand_status(status), self.models["models"]):
            for field in ("key", "modelId", "catalogModelId", "apiIds", "status", "retirementDate", "retirementNotBefore", "statusSince"):
                self.assertEqual(compact[field], whole.get(field), (whole["key"], field))


if __name__ == "__main__":
    unittest.main()
