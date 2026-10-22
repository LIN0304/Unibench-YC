"""The release ledger keeps reviewed dates, counts models once and never invents.

Checked against the committed ledger and against small built-in inputs; no
test touches the network.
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
SCRIPT = ROOT / "scripts/build-release-ledger.py"
LEDGER = ROOT / "data/releases/ledger.json"
INDEX = ROOT / "data/releases/ledger-index.json"
REGISTRY = ROOT / "data/frontier/registry.json"
HISTORY = ROOT / "data/history/releases.json"

# The dates tests/test_release_registry.py pins for the 2026-09-20 entries.
REGISTRY_FIXTURE_DATES = {
    "gemini-3-8-live": "2026-09-15",
    "gemini-3-8-live-extended-thinking": "2026-09-15",
    "qwen3-8-omni-flash": "2026-09-18",
    "qwen3-8-livetranslate-flash-realtime": "2026-09-17",
    "qwen-mt-uni": "2026-09-16",
    "happyoyster-1-0-adventure": "2026-09-18",
}
# Harness, base-checkpoint and fewer-safeguards identities: never models.
CONFIGURATIONS = {
    "deepseek-v4-1-flash-harness-claude-code", "deepseek-v4-1-flash-harness-codex",
    "deepseek-v4-1-flash-harness-opencode", "deepseek-v4-1-flash-harness-pi",
    "deepseek-v4-1-flash-harness-mini-swe", "deepseek-v4-1-flash-harness-dsh-minimal",
    "deepseek-v4-1-flash-harness-dsh-standard", "deepseek-v4-1-flash-harness-dsh-ptc",
    "deepseek-v4-1-flash-base", "deepseek-v4-flash-base", "deepseek-v4-pro-base",
    "claude-mythos-fable-5-fewer-safeguards", "claude-mythos-fable-5-1-fewer-safeguards",
}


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
    spec = importlib.util.spec_from_file_location("release_ledger_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def placed(model):
    placement = model["placement"]
    return model["events"][placement["eventIndex"]] if placement else None


def origin(source):
    # The file omits "history", the common case (decodeLedger() restores it).
    return source.get("origin", "history")


def announcement_id(model):
    event = placed(model)
    return f"{model['provider']}|{event['date']}|{event['sources'][0]['url']}" if event else None


class CommittedLedgerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ledger = json.loads(LEDGER.read_text())
        cls.models = {model["id"]: model for model in cls.ledger["models"]}
        cls.registry = json.loads(REGISTRY.read_text())["models"]

    def test_registry_dates_survive_exactly(self):
        dated = [entry for entry in self.registry if entry.get("releasedAt")]
        self.assertEqual(len(dated), 21)
        for entry in dated:
            with self.subTest(model=entry["id"]):
                events = [e for e in self.models[entry["id"]]["events"] if origin(e["sources"][0]) == "registry"]
                self.assertEqual(len(events), 1)
                self.assertEqual((events[0]["date"], events[0]["check"]), (entry["releasedAt"], "confirmed"))
                self.assertEqual(events[0]["sources"][0]["url"], entry["releaseDateSourceUrl"])
        for model_id, day in REGISTRY_FIXTURE_DATES.items():
            self.assertEqual(placed(self.models[model_id])["date"], day)

    def test_mistral_medium_3_5_keeps_its_rejected_registry_event(self):
        events = self.models["mistral-medium-3-5"]["events"]
        rejected = [e for e in events if e["check"] == "rejected" and origin(e["sources"][0]) == "registry"]
        self.assertEqual(len(rejected), 1)
        self.assertIsNone(rejected[0]["date"])
        self.assertEqual(len(rejected[0]["labels"]), 3)
        # A rejected date is never the placement.
        self.assertNotEqual(placed(self.models["mistral-medium-3-5"])["check"], "rejected")

    def test_configurations_never_become_models(self):
        self.assertFalse(CONFIGURATIONS & set(self.models))
        folded = {i for model in self.models.values() for i in model["catalog"]["scoreIdentities"]}
        self.assertTrue(CONFIGURATIONS <= folded)
        for model in self.models.values():
            self.assertIn(model["unit"], ("model", "preview", "snapshot", "variant"))

    def test_catalog_identities_are_all_present(self):
        cards = {model["catalog"]["modelCard"] for model in self.models.values() if model["catalog"]["modelCard"]}
        # 75 score identities + 6 registry-only - 13 configurations.
        self.assertEqual(len(cards), 68)

    def test_gpt_5_6_co_announcement_is_one_announcement(self):
        ids = ["gpt-5-6-sol", "gpt-5-6-terra", "gpt-5-6-luna", "gpt-5-6-sol-ultra"]
        self.assertEqual(len({announcement_id(self.models[i]) for i in ids}), 1)

    def test_paper_never_places(self):
        for model in self.models.values():
            event = placed(model)
            if event:
                self.assertIn(event["kind"], ("announcement", "ga", "api-availability", "open-weights"), model["id"])
        qwen3_omni = self.models["qwen3-omni"]
        self.assertTrue(all(e["kind"] == "paper" for e in qwen3_omni["events"]))
        self.assertIsNone(qwen3_omni["placement"])

    def test_placement_prefers_confirmed(self):
        for model in self.models.values():
            event = placed(model)
            confirmed = [e for e in model["events"] if e["check"] == "confirmed" and e["date"]
                         and e["kind"] in ("announcement", "ga", "api-availability", "open-weights")]
            if confirmed:
                self.assertEqual(model["placement"]["check"], "confirmed", model["id"])
                self.assertEqual(event["date"], min(e["date"] for e in confirmed), model["id"])

    def test_claude_3_haiku_is_a_ledger_only_model(self):
        model = self.models["ledger:anthropic:claude-3-haiku-20240307"]
        self.assertIsNone(model["catalog"]["modelCard"])
        self.assertIn("claude-3-haiku-20240307", model["apiIds"])

    def test_no_placed_date_lacks_a_source_url(self):
        for model in self.models.values():
            event = placed(model)
            if event:
                self.assertTrue(event["sources"][0]["url"], model["id"])
            for event in model["events"]:
                if event["date"] and event["check"] in ("confirmed", "unverified"):
                    self.assertTrue(event["sources"][0]["url"], model["id"])

    def test_confirmed_history_events_come_from_confirmed_records(self):
        records = json.loads(HISTORY.read_text())["releases"]
        by_claim = {}
        for record in records:
            by_claim.setdefault((record["provider"], record["sourceUrl"], record["date"]), []).append(record)
            view = record.get("verification") or {}
            if view.get("status") == "corrected" and view.get("url"):
                # A corrected date is sourced to the page the check used.
                by_claim.setdefault((record["provider"], view["url"], record["date"]), []).append(record)
        for model in self.models.values():
            for event in model["events"]:
                if event["check"] != "confirmed":
                    continue
                for source in event["sources"]:
                    if origin(source) != "history":
                        continue
                    matches = by_claim.get((model["provider"], source["url"], event["date"]), [])
                    self.assertTrue(matches, (model["id"], source["url"]))
                    self.assertTrue(
                        any(r["check"] == "confirmed" and r["verification"]["status"] in ("confirmed", "corrected") for r in matches),
                        (model["id"], source["url"]),
                    )

    def test_one_model_never_holds_another_models_api_ids(self):
        # The DevDay 2025 record names GPT-5 pro, gpt-realtime-mini,
        # gpt-image-1-mini and Sora 2; each is its own model (D-18).
        self.assertEqual(self.models["ledger:openai:sora-2"]["apiIds"], ["sora-2"])
        for api_id in ("gpt-realtime-mini", "gpt-image-1-mini", "gpt-5-pro-2025-10-06"):
            owners = [m["id"] for m in self.models.values() if api_id in m["apiIds"]]
            self.assertEqual(owners, [f"ledger:openai:{api_id}"])
        self.assertEqual(self.models["ledger:openai:o3"]["apiIds"], ["o3", "o3-2025-04-16"])
        self.assertIn("o4-mini", self.models["ledger:openai:o4-mini"]["apiIds"])
        held = {}
        for model in self.models.values():
            for api_id in model["apiIds"]:
                key = (model["provider"], api_id.casefold())
                self.assertNotIn(key, held, f"{api_id} in {model['id']} and {held.get(key)}")
                held[key] = model["id"]

    def test_another_platforms_listing_joins_the_models_it_names(self):
        # "GLM-5 / GLM-5.1" on Alibaba's Qwen AI platform names GLM-5 (paper)
        # and GLM-5.1 (Model Card): no second GLM-5, and the platform's ids
        # never become the maker's API ids (D-28).
        glm = [m for m in self.models.values() if m["provider"] == "Z.ai"]
        self.assertFalse([m["id"] for m in glm if any("/" in i for i in m["apiIds"])])
        self.assertNotIn("ledger:z-ai:zhipu/glm-5", self.models)
        self.assertNotIn("ledger:z-ai:zhipu/glm-5.1", self.models)
        for model_id in ("ledger:z-ai:glm-5", "glm-5-1"):
            kinds = {(e["kind"], e["date"]) for e in self.models[model_id]["events"]}
            self.assertIn(("other", "2026-05-19"), kinds, model_id)

    def test_a_corrected_date_is_sourced_to_the_check(self):
        grok = self.models["grok-4-5"]
        event = placed(grok)
        self.assertEqual((event["date"], event["check"]), ("2026-07-08", "confirmed"))
        self.assertEqual(event["sources"][0]["url"], "https://x.ai/news/grok-4-5")
        self.assertEqual(event["verification"]["url"], "https://x.ai/news/grok-4-5")
        self.assertIn("16 Jul 2026", event["note"])

    def test_default_rows_read_differently(self):
        seen = {}
        for model in self.models.values():
            if model["unit"] != "model":
                continue
            key = (model["provider"], " ".join(model["name"].casefold().split()))
            self.assertNotIn(key, seen, f"{model['id']} and {seen.get(key)}")
            seen[key] = model["id"]
        self.assertEqual(self.models["ledger:anthropic:claude-1.2"]["name"], "Claude 1 (claude-1.2)")
        self.assertEqual(self.models["ledger:openai:gpt-5"]["name"], "GPT-5")
        self.assertEqual(self.models["ledger:openai:gpt-4-0613"]["name"], "GPT-4 (0613)")

    def test_retired_dated_ids_of_a_known_model_are_snapshots(self):
        for snapshot_id, parent in (
            ("ledger:openai:gpt-4o-2024-11-20", "ledger:openai:gpt-4o"),
            ("ledger:openai:gpt-3.5-turbo-1106", "ledger:openai:gpt-3.5-turbo"),
            ("ledger:google:gemini-1.5-flash-001", "ledger:google:gemini-1.5-flash"),
            ("ledger:google:gemini-1.5-pro-002", "ledger:google:gemini-1.5-pro"),
            ("ledger:alibaba:qwen3.7-max-2026-06-08", "ledger:alibaba:qwen3.7-max"),
        ):
            model = self.models[snapshot_id]
            self.assertEqual((model["unit"], model["parentId"]), ("snapshot", parent), snapshot_id)

    def test_tiers_and_snapshots_released_together_are_not_counted_twice(self):
        self.assertEqual(
            (self.models["ledger:openai:sora-2-pro"]["unit"], self.models["ledger:openai:sora-2-pro"]["parentId"]),
            ("variant", "ledger:openai:sora-2"),
        )
        snapshot = self.models["ledger:openai:gpt-4-0613"]
        self.assertEqual((snapshot["unit"], snapshot["parentId"]), ("snapshot", "ledger:openai:gpt-4"))
        # A lone dated id is a model of its own: Mistral Large 2 (2407).
        self.assertEqual(self.models["ledger:mistral-ai:mistral-large-2407"]["unit"], "model")

    def test_api_ids_are_ids_a_provider_serves(self):
        builder = load_builder()
        for model in self.models.values():
            for api_id in model["apiIds"]:
                self.assertRegex(api_id, builder.API_ID.pattern + "$", model["id"])
        self.assertNotIn("ledger:meta:llama-4-scout---id-not-seen", self.models)
        self.assertIn("speech-02-hd", self.models["ledger:minimax:speech-02-hd"]["apiIds"])

    def test_no_date_found_only_for_models_with_no_date(self):
        builder = load_builder()
        index = json.loads(INDEX.read_text())
        states = [builder.date_state(model) for model in self.models.values()]
        self.assertEqual(index["countsAllUnits"], {state: states.count(state) for state in builder.DATE_STATES})
        # "counts" is the view's default unit (D-18: models only), so the
        # Overview's "confirmed releases" equals the Model releases view's.
        default = [builder.date_state(m) for m in self.models.values() if m["unit"] == "model"]
        self.assertEqual(index["counts"], {state: default.count(state) for state in builder.DATE_STATES})
        for model in self.models.values():
            if builder.date_state(model) == "undated":
                self.assertFalse([e for e in model["events"] if e["date"] and e["check"] != "rejected"], model["id"])
        # Qwen3-Omni has only a paper: a date, not a release date.
        self.assertEqual(builder.date_state(self.models["qwen3-omni"]), "unplaced")

    def test_providers_are_canonical_and_ids_unique(self):
        builder = load_builder()
        self.assertEqual(len(self.models), len(self.ledger["models"]))
        for model in self.models.values():
            self.assertIn(model["provider"], builder.CANONICAL_PROVIDERS)

    def test_index_decodes_to_the_ledger(self):
        index = json.loads(INDEX.read_text())
        providers, slugs = index["providers"], index["providerSlugs"]
        self.assertEqual(len(index["entries"]), len(self.models))
        for row in index["entries"]:
            entry = dict(zip(index["fields"], row))
            provider = providers[entry["provider"]]
            model_id = entry["id"]
            if model_id.startswith("~"):
                model_id = f"ledger:{slugs[entry['provider']]}:{model_id[1:]}"
            model = self.models[model_id]
            self.assertEqual(model["provider"], provider)
            event = placed(model)
            self.assertEqual(entry["placementDate"], event["date"] if event else None)

    def test_sizes_stay_in_budget(self):
        self.assertLessEqual(LEDGER.stat().st_size, 400_000)
        self.assertLessEqual(INDEX.stat().st_size, 40_000)
        self.assertLessEqual((ROOT / "data/benchmarks/families.json").stat().st_size, 180_000)
        self.assertLessEqual((ROOT / "data/benchmarks/record-families.json").stat().st_size, 25_000)

    def test_check_is_clean(self):
        builder = load_builder()
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = builder.main(["--check"])
        self.assertEqual(code, 0, stderr.getvalue())


class LedgerRuleTests(unittest.TestCase):
    """build() on small inputs: one rule per test."""

    def setUp(self):
        self.builder = load_builder()
        self.inputs, _ = self.builder.load_inputs()
        self.inputs["releases"] = {"importedAt": None, "releases": []}
        self.inputs["lifecycle"] = {"importedAt": None, "lifecycle": []}

    def record(self, **fields):
        base = {
            "batch": "t", "ref": "t#0", "provider": "Anthropic", "model": "Claude Test", "family": "Claude",
            "apiIds": ["claude-test"], "kind": "announcement", "date": "2025-01-10", "precision": "day",
            "check": "confirmed", "checkReason": None, "dateBasis": "source",
            "sourceUrl": "https://example.org/a", "sourceTitle": "t", "sourceType": "primary",
            "evidence": "e", "platform": "first-party-api", "useAsRelease": True, "inUniBench": False,
            "uniBenchIds": [], "verification": {"status": "confirmed"}, "notes": None, "extra": {},
        }
        return {**base, **fields}

    def models(self):
        return {model["id"]: model for model in self.builder.build(self.inputs)["models"]}

    def test_placement_prefers_a_later_confirmed_date_over_an_earlier_unverified_one(self):
        self.inputs["releases"]["releases"] = [
            self.record(date="2025-01-01", check="unverified", sourceUrl="https://example.org/u"),
            self.record(date="2025-02-01", kind="ga", sourceUrl="https://example.org/c"),
        ]
        model = self.models()["ledger:anthropic:claude-test"]
        self.assertEqual(model["placement"]["check"], "confirmed")
        self.assertEqual(placed(model)["date"], "2025-02-01")

    def test_unverified_places_only_when_nothing_is_confirmed(self):
        self.inputs["releases"]["releases"] = [self.record(check="unverified")]
        self.assertEqual(self.models()["ledger:anthropic:claude-test"]["placement"]["check"], "unverified")

    def test_paper_and_third_party_never_place(self):
        self.inputs["releases"]["releases"] = [
            self.record(kind="paper"),
            self.record(date="2025-03-01", useAsRelease=False, sourceUrl="https://example.org/p"),
        ]
        model = self.models()["ledger:anthropic:claude-test"]
        self.assertIsNone(model["placement"])
        self.assertEqual({e["kind"] for e in model["events"]}, {"paper", "other"})

    def test_rejected_never_places(self):
        self.inputs["releases"]["releases"] = [self.record(check="rejected")]
        self.assertIsNone(self.models()["ledger:anthropic:claude-test"]["placement"])

    def test_a_contradicting_confirmed_history_date_stops_the_build(self):
        self.inputs["releases"]["releases"] = [
            self.record(provider="OpenAI", model="GPT-6 Astra", apiIds=["gpt-6-astra"], date="2026-09-04"),
        ]
        with self.assertRaises(self.builder.LedgerError):
            self.builder.build(self.inputs)

    def test_an_agreeing_history_date_joins_the_registry_event(self):
        self.inputs["releases"]["releases"] = [
            self.record(provider="OpenAI", model="GPT-6 Astra", apiIds=["gpt-6-astra"], date="2026-09-03"),
        ]
        model = self.models()["gpt-6-astra"]
        registry = [e for e in model["events"] if origin(e["sources"][0]) == "registry"][0]
        self.assertEqual([origin(s) for s in registry["sources"]], ["registry", "history"])

    def test_names_never_join_different_api_ids(self):
        self.inputs["releases"]["releases"] = [
            self.record(model="Claude Test", apiIds=["claude-test-1"]),
            self.record(model="Claude Test (upgraded)", apiIds=["claude-test-2"], sourceUrl="https://example.org/b"),
        ]
        models = self.models()
        self.assertIn("ledger:anthropic:claude-test-1", models)
        self.assertIn("ledger:anthropic:claude-test-2", models)

    def test_lifecycle_only_identities_become_unplaced_models(self):
        self.inputs["lifecycle"]["lifecycle"] = [
            {"provider": "Anthropic", "apiId": "claude-old-1", "model": "Claude Old", "platform": "first-party-api"},
            {"provider": "Thinking Machines Lab", "apiId": "Qwen-X", "model": "Qwen X", "platform": "tinker"},
        ]
        models = self.models()
        old = models["ledger:anthropic:claude-old-1"]
        self.assertIsNone(old["placement"])
        self.assertIsNone(old["catalog"]["modelCard"])
        self.assertNotIn("ledger:thinking-machines-lab:qwen-x", models)

    def test_a_record_naming_several_models_gives_each_its_own(self):
        self.inputs["releases"]["releases"] = [
            self.record(provider="OpenAI", model="Sora Test", apiIds=["sora-test", "sora-test-pro"],
                        sourceUrl="https://example.org/s"),
            self.record(provider="OpenAI", model="Tester pro, rt-test-mini, Sora Test (API)", kind="api-availability",
                        apiIds=["tester-pro-2025-10-06", "rt-test-mini", "sora-test", "sora-test-pro"],
                        date="2025-10-06", sourceUrl="https://example.org/d"),
        ]
        models = self.models()
        sora = models["ledger:openai:sora-test"]
        self.assertEqual(sora["apiIds"], ["sora-test"])
        self.assertEqual({e["date"] for e in sora["events"]}, {"2025-01-10", "2025-10-06"})
        pro = models["ledger:openai:sora-test-pro"]
        self.assertEqual((pro["unit"], pro["parentId"]), ("variant", "ledger:openai:sora-test"))
        mini = models["ledger:openai:rt-test-mini"]
        self.assertEqual((mini["apiIds"], mini["unit"]), (["rt-test-mini"], "model"))
        # The record's own words name a model when they match its API id.
        self.assertEqual(models["ledger:openai:tester-pro-2025-10-06"]["name"], "Tester pro")
        # Each event says which of the record's ids it is about.
        self.assertEqual(mini["events"][0]["apiIds"], ["rt-test-mini"])

    def test_dated_ids_released_beside_their_model_are_snapshots(self):
        self.inputs["releases"]["releases"] = [
            self.record(model="Claude Test", apiIds=["claude-test", "claude-test-0301"]),
            self.record(model="Claude Test 0613 / Claude Other", apiIds=["claude-test-0613", "claude-other"],
                        date="2025-06-13", sourceUrl="https://example.org/j"),
            self.record(model="Claude Test 2407", apiIds=["claude-test-2407"], date="2025-07-24",
                        sourceUrl="https://example.org/k"),
        ]
        models = self.models()
        self.assertEqual(models["ledger:anthropic:claude-test"]["apiIds"], ["claude-test", "claude-test-0301"])
        snapshot = models["ledger:anthropic:claude-test-0613"]
        self.assertEqual((snapshot["unit"], snapshot["parentId"]), ("snapshot", "ledger:anthropic:claude-test"))
        self.assertEqual(models["ledger:anthropic:claude-other"]["unit"], "model")
        # Alone, a dated id is a new model (Mistral's YYMM versions are).
        self.assertEqual(models["ledger:anthropic:claude-test-2407"]["unit"], "model")

    def test_a_split_record_joins_known_models_by_name(self):
        self.inputs["releases"]["releases"] = [
            self.record(model="Claude Alpha", apiIds=[], kind="paper"),
            self.record(model="Claude Alpha / Claude Beta", apiIds=["claude-alpha", "claude-beta"],
                        date="2025-03-01", sourceUrl="https://example.org/f"),
        ]
        models = self.models()
        alpha = [m for m in models.values() if m["name"] == "Claude Alpha"]
        self.assertEqual([m["id"] for m in alpha], ["ledger:anthropic:claude-alpha"])
        self.assertEqual(alpha[0]["apiIds"], ["claude-alpha"])
        self.assertEqual({e["kind"] for e in alpha[0]["events"]}, {"paper", "announcement"})
        self.assertEqual(models["ledger:anthropic:claude-beta"]["apiIds"], ["claude-beta"])

    def test_another_platforms_ids_never_become_api_ids(self):
        listing = dict(platform="third-party:platform-example", useAsRelease=False, kind="api-availability",
                       date="2025-05-01", check="unverified", verification={"status": "unverified"},
                       sourceUrl="https://example.org/p")
        self.inputs["releases"]["releases"] = [
            self.record(model="Claude Alpha", apiIds=[], kind="paper"),
            self.record(model="Claude Alpha / Claude Gamma", apiIds=["HOST/Claude-Alpha", "HOST/Claude-Gamma"], **listing),
            self.record(model="Claude Delta", apiIds=["HOST/Claude-Delta"], **listing),
        ]
        models = {k: m for k, m in self.models().items() if m["catalog"]["modelCard"] is None}
        self.assertFalse([m["id"] for m in models.values() if m["apiIds"]])
        names = sorted(m["name"] for m in models.values())
        self.assertEqual(names, ["Claude Alpha", "Claude Delta", "Claude Gamma"])
        for model in models.values():
            self.assertIsNone(model["placement"], model["id"])

    def test_a_corrected_record_puts_the_checkers_source_first(self):
        self.inputs["releases"]["releases"] = [
            self.record(date="2025-07-08", sourceUrl="https://example.org/news",
                        evidence="Introducing Claude Test | Jul 16, 2025",
                        verification={"status": "corrected", "url": "https://example.org/news/claude-test",
                                      "method": "search", "checkedOn": None, "note": None},
                        extra={"original": {"date": "2025-07-16", "precision": "day"}}),
        ]
        event = placed(self.models()["ledger:anthropic:claude-test"])
        self.assertEqual([s["url"] for s in event["sources"]],
                         ["https://example.org/news/claude-test", "https://example.org/news"])
        self.assertEqual(event["verification"]["url"], "https://example.org/news/claude-test")
        self.assertIn("16 Jul 2025", event["note"])

    def test_a_notice_about_a_dated_id_of_a_known_model_is_a_snapshot(self):
        self.inputs["releases"]["releases"] = [self.record(apiIds=["claude-test"])]
        row = {"provider": "Anthropic", "platform": "first-party-api"}
        self.inputs["lifecycle"]["lifecycle"] = [
            {**row, "apiId": "claude-test-20250301", "model": "Claude Test (20250301)"},
            {**row, "apiId": "claude-one-1.1", "model": "Claude One"},
            {**row, "apiId": "claude-one-1.2", "model": "Claude One, alias claude-one"},
        ]
        models = self.models()
        snapshot = models["ledger:anthropic:claude-test-20250301"]
        self.assertEqual((snapshot["unit"], snapshot["parentId"]), ("snapshot", "ledger:anthropic:claude-test"))
        # Two notices naming "Claude One" stay apart by API id; asides go.
        self.assertEqual(models["ledger:anthropic:claude-one-1.1"]["name"], "Claude One (claude-one-1.1)")
        self.assertEqual(models["ledger:anthropic:claude-one-1.2"]["name"], "Claude One (claude-one-1.2)")

    def test_lifecycle_rows_give_only_real_api_ids(self):
        self.inputs["releases"]["releases"] = [self.record(apiIds=["claude-test"])]
        row = {"provider": "Anthropic", "platform": "first-party-api", "model": "x"}
        self.inputs["lifecycle"]["lifecycle"] = [
            {**row, "apiId": "(Claude Placeholder - id not seen)"},
            {**row, "apiId": "speech-a / speech-b"},
            {**row, "apiId": "music-a, music-b"},
            {**row, "apiId": "claude-test (snapshots)"},
            {**row, "apiId": "claude-audio (variants)"},
            {**row, "apiId": "Lyrics Generation"},
        ]
        result = self.builder.build(self.inputs)
        models = {model["id"]: model for model in result["models"]}
        held = sorted(api_id for model in models.values() if model["id"].startswith("ledger:anthropic:")
                      for api_id in model["apiIds"])
        self.assertEqual(held, ["claude-test", "music-a", "music-b", "speech-a", "speech-b"])
        self.assertEqual(models["ledger:anthropic:claude-test"]["apiIds"], ["claude-test"])
        self.assertEqual(len([n for n in result["notes"] if "names no single API id" in n]), 3)

    def test_a_date_that_is_not_a_release_date_is_not_undated(self):
        self.inputs["releases"]["releases"] = [
            self.record(kind="paper"),
            self.record(model="Claude Bare", apiIds=["claude-bare"], date=None, precision=None, check="undated"),
        ]
        models = self.models()
        self.assertEqual(self.builder.date_state(models["ledger:anthropic:claude-test"]), "unplaced")
        self.assertEqual(self.builder.date_state(models["ledger:anthropic:claude-bare"]), "undated")

    def test_a_non_canonical_provider_stops_the_build(self):
        self.inputs["releases"]["releases"] = [self.record(provider="Acme")]
        with self.assertRaises(self.builder.LedgerError):
            self.builder.build(self.inputs)

    def test_a_dated_event_without_a_url_stops_the_build(self):
        self.inputs["releases"]["releases"] = [self.record(sourceUrl=None)]
        with self.assertRaises(self.builder.LedgerError):
            self.builder.build(self.inputs)

    def test_a_configuration_never_becomes_a_model(self):
        registry = copy.deepcopy(self.inputs["registry"])
        self.inputs["registry"] = registry
        registry["models"].append({**registry["models"][0], "id": "deepseek-v4-1-flash-harness-pi", "scoreModelIds": []})
        with self.assertRaises(self.builder.LedgerError):
            self.builder.build(self.inputs)

    def test_history_not_imported_still_builds_from_the_registry(self):
        result = self.builder.build(self.inputs)
        placed_models = [m for m in result["models"] if m["placement"]]
        self.assertTrue(all(m["catalog"]["modelCard"] for m in result["models"]))
        self.assertGreaterEqual(len(placed_models), 21)


if __name__ == "__main__":
    unittest.main()
