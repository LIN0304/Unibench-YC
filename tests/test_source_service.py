"""Real HTTP contracts and mocked public-network boundary checks."""

import http.client
import hashlib
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace
from unittest import mock

from datetime import datetime, timezone

from backend import fetcher
from backend.service import LocalHTTPServer, SourceService, make_handler, now
from backend.sources import DEFAULT_RESPONSE_BYTES, MAX_REVIEWED_RESPONSE_BYTES, load_model_coverage, load_sources, normalized_url, response_limit

ROOT = Path(__file__).resolve().parents[1]


class FixedSourcesTests(unittest.TestCase):
    def test_review_and_research_sources_use_explicit_fixed_paths_not_all_seeds(self):
        sources, _, _ = load_sources(ROOT)
        review_data = json.loads((ROOT / "data/reviews/epoch-reviews.json").read_text())
        research_data = json.loads((ROOT / "data/reviews/research-sources.json").read_text())
        reviews = [source for source in sources if source["kind"] == "review"]
        research = [source for source in sources if source["kind"] == "research"]
        expected_review_urls = {row["reviewUrl"] for row in review_data["reviews"]}
        expected_review_urls.update(review_data[key]["url"] for key in ["sourceCatalog", "methodology"])
        self.assertEqual({source["url"] for source in reviews}, expected_review_urls)
        self.assertEqual(len(reviews), 15)
        self.assertEqual({source["url"] for source in research}, {row["url"] for row in research_data["sources"]})
        self.assertEqual({identifier for source in research for identifier in source["relatedIds"]}, {"weirdml-v2", "weirdml-v3", "cua-bench"})
        self.assertEqual(len(research), 3)
        for source in reviews + research:
            self.assertEqual(source["id"], source["kind"] + "-" + hashlib.sha256(source["url"].encode()).hexdigest()[:20])
            self.assertNotIn("pricingSource", source)
        for review in review_data["reviews"]:
            self.assertTrue(any(review["id"] in source["relatedIds"] for source in reviews))

    def test_generated_registry_matches_current_fixed_paths(self):
        stored = json.loads((ROOT / "data/live/source-registry.json").read_text())
        sources, coverage, version = load_sources(ROOT)
        self.assertEqual(stored["registryVersion"], version)
        self.assertEqual(stored["sources"], sources)
        self.assertEqual(stored["benchmarks"], coverage)
        self.assertEqual(stored["models"], load_model_coverage(ROOT))
    def test_every_exact_model_has_inspectable_source_paths(self):
        coverage = load_model_coverage(ROOT)
        known = set()
        for path in (ROOT / "data/scores").glob("*.json"):
            known.update(model["id"] for model in json.loads(path.read_text()).get("models", []))
        self.assertEqual({model["modelId"] for model in coverage}, known)
        self.assertTrue(all(model["releaseSourceUrl"] or model["reports"] or model["pricingSourceUrl"] for model in coverage))
    def test_every_original_benchmark_has_fixed_path_and_preserved_references(self):
        sources, coverage, version = load_sources(ROOT)
        self.assertEqual(len(coverage), 527)
        self.assertEqual({row["benchmarkId"] for row in coverage}, {f"B{index:04}" for index in range(1, 528)})
        self.assertTrue(all(row["primaryUrl"].startswith(("https://", "http://")) for row in coverage))
        self.assertEqual(len({row["id"] for row in sources}), len(sources))
        self.assertEqual(len(version), 64)
        covered_ids = {value for source in sources if source["kind"] == "benchmark" for value in source["relatedIds"]}
        self.assertEqual(covered_ids, {row["benchmarkId"] for row in coverage})

    def test_dangerous_url_schemes_credentials_and_ports_rejected(self):
        for url in ["file:///etc/passwd", "http://secret@domain.com", "https://domain.com:9000", "https://domain.com/\nheader", "javascript:alert(1)"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                normalized_url(url)

    def test_reviewed_source_migrations_preserve_historical_urls_and_versions(self):
        sources, coverage, _ = load_sources(ROOT)
        old_frames = "https://ukgovernmentbeis.github.io/inspect_evals/evals/frames/index.html"
        shared_implementation = "https://github.com/sahil350/frames-eval/blob/2fbb1a123431d559180547e325f0765d97ab2a39/src/frames_eval/frames.py"
        frames = next(row for row in coverage if row["benchmarkId"] == "B0322")
        self.assertEqual(frames["primaryUrl"], shared_implementation)
        self.assertEqual(frames["historicalPrimaryUrl"], old_frames)
        self.assertEqual(frames["references"]["canonical_url"], old_frames)
        fixed_source = next(row for row in sources if "B0322" in row["relatedIds"])
        self.assertEqual((fixed_source["id"], fixed_source["url"]), ("benchmark-805326011d6eb5c6369b", shared_implementation))
        osworld = next(row for row in coverage if row["benchmarkId"] == "B0147")
        self.assertEqual(osworld["primaryUrl"], "https://osworld-v1.xlang.ai/")
        self.assertEqual(osworld["historicalPrimaryUrl"], "https://os-world.github.io/")
        self.assertEqual(osworld["references"]["canonical_url"], "https://os-world.github.io/")
        source = next(source for source in sources if "B0147" in source["relatedIds"])
        self.assertEqual(source["historicalUrl"], osworld["historicalPrimaryUrl"])
        self.assertIn("separate catalog record", source["migration"]["reason"])
        partbench = next(row for row in coverage if row["benchmarkId"] == "B0164")
        self.assertEqual(partbench["primaryUrl"], "https://normal.ai/")

    def test_larger_response_budgets_apply_only_to_exact_reviewed_sources(self):
        sources, _, _ = load_sources(ROOT)
        exceptions = {source["url"]: source["maxBytes"] for source in sources if "maxBytes" in source}
        self.assertEqual(exceptions, {"https://www.vals.ai/benchmarks/legal_research": MAX_REVIEWED_RESPONSE_BYTES,
                                     "https://mls-bench.com/": MAX_REVIEWED_RESPONSE_BYTES})
        self.assertEqual(response_limit("https://example.com/"), DEFAULT_RESPONSE_BYTES)
        for url, limit in [("https://other.example/", MAX_REVIEWED_RESPONSE_BYTES),
                           ("https://mls-bench.com/other", MAX_REVIEWED_RESPONSE_BYTES),
                           ("https://mls-bench.com/", MAX_REVIEWED_RESPONSE_BYTES + 1),
                           ("https://mls-bench.com/", True)]:
            with self.subTest(url=url, limit=limit), self.assertRaises(ValueError):
                response_limit(url, limit)

    def test_dns_rejects_loopback_private_reserved_and_mixed_answers(self):
        for addresses in [["127.0.0.1"], ["10.0.0.1"], ["169.254.169.254"], ["::1"], ["93.184.216.34", "192.168.1.1"]]:
            results = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, 443)) for address in addresses]
            with self.subTest(addresses=addresses), mock.patch.object(socket, "getaddrinfo", return_value=results), self.assertRaisesRegex(ValueError, "public network"):
                fetcher.public_addresses("source.example", 443)

    def test_public_address_is_returned_for_pinned_connection(self):
        result = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]
        with mock.patch.object(socket, "getaddrinfo", return_value=result):
            self.assertEqual(fetcher.public_addresses("source.example", 443), ["93.184.216.34"])

    def test_redirect_to_unregistered_host_cannot_be_fetched(self):
        response = mock.Mock(status=302)
        response.getheader.side_effect = lambda key: "https://other.example/" if key == "Location" else None
        connection = mock.Mock()
        connection.getresponse.return_value = response
        with mock.patch.object(fetcher, "public_addresses", return_value=["93.184.216.34"]), mock.patch.object(fetcher, "PinnedHTTPSConnection", return_value=connection) as constructor:
            with self.assertRaisesRegex(ValueError, "outside the fixed"):
                fetcher.retrieve("https://source.example/report", {"source.example"})
            constructor.assert_called_once_with("source.example", "93.184.216.34", 443, fetcher.TIMEOUT)
            connection.close.assert_called_once()

    def test_https_redirect_cannot_downgrade_security(self):
        response = mock.Mock(status=302)
        response.getheader.side_effect = lambda key: "http://source.example/" if key == "Location" else None
        connection = mock.Mock()
        connection.getresponse.return_value = response
        with mock.patch.object(fetcher, "public_addresses", return_value=["93.184.216.34"]), mock.patch.object(fetcher, "PinnedHTTPSConnection", return_value=connection):
            with self.assertRaisesRegex(ValueError, "downgrade"):
                fetcher.retrieve("https://source.example/report", {"source.example"})

    def test_response_size_and_encoding_are_bounded(self):
        for headers, chunks in [({"Content-Length": "999"}, []), ({}, [b"12345"]), ({"Content-Encoding": "gzip"}, [b"abc", b""])]:
            response = mock.Mock(status=200)
            response.getheader.side_effect = lambda key: headers.get(key)
            response.read1.side_effect = chunks
            connection = mock.Mock(sock=None)
            connection.getresponse.return_value = response
            with self.subTest(headers=headers), mock.patch.object(fetcher, "public_addresses", return_value=["93.184.216.34"]), mock.patch.object(fetcher, "PinnedHTTPSConnection", return_value=connection), self.assertRaisesRegex(ValueError, "byte limit|encoding"):
                fetcher.retrieve("https://source.example/report", {"source.example"}, max_bytes=4)


class SourceHTTPTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.body = b"first verified source body"
        self.failure = None
        self.calls = []

        def retrieve(url, hosts):
            self.calls.append(url)
            if self.failure:
                raise ValueError(self.failure)
            return {"body": self.body, "finalUrl": url, "httpStatus": 200, "contentType": "text/html"}

        self.service = SourceService(ROOT, cache=Path(self.directory.name), fetch=retrieve, workers=2)
        self.source_id = next(row["id"] for row in self.service.sources if row["kind"] == "benchmark")
        self.server = LocalHTTPServer(("127.0.0.1", 0), make_handler(self.service))
        self.thread = threading.Thread(target=lambda: self.server.serve_forever(poll_interval=0.01), daemon=True)
        self.thread.start()
        self.addCleanup(self.close)

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.service.close()

    def request(self, method, path, data=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        actual_headers = {"Content-Type": "application/json", **(headers or {})}
        connection.request(method, path, json.dumps(data) if data is not None else None, actual_headers)
        response = connection.getresponse()
        content = response.read()
        status = response.status
        connection.close()
        return status, json.loads(content)

    def refresh(self):
        status, result = self.request("POST", "/api/refresh", {"sourceIds": [self.source_id]})
        self.assertEqual(status, 202, result)
        deadline = time.monotonic() + 5
        while self.service.status()["running"] and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertFalse(self.service.status()["running"])
        return self.service.states[self.source_id]

    def test_status_registry_pagination_and_coverage(self):
        status, result = self.request("GET", "/api/status")
        self.assertEqual(status, 200)
        self.assertFalse(result["monitor"]["enabled"])
        self.assertEqual(result["coverage"]["withFixedSource"], 527)
        status, result = self.request("GET", "/api/sources?kind=benchmark&limit=5&offset=2")
        self.assertEqual(status, 200)
        self.assertEqual(len(result["sources"]), 5)
        self.assertTrue(all(row["state"]["status"] == "pending" for row in result["sources"]))
        self.assertEqual(self.request("GET", "/api/sources?limit=not-number")[0], 400)
        _, pricing = self.request("GET", "/api/sources?kind=price&limit=100")
        self.assertGreater(pricing["total"], 0)
        self.assertTrue(all(source["kind"] == "pricing" for source in pricing["sources"]))

    def test_first_check_change_unchanged_and_failure_preserve_last_good_snapshot(self):
        first = dict(self.refresh())
        self.assertTrue(first["firstCheck"])
        self.assertFalse(first["contentChanged"])
        self.assertEqual(first["status"], "unchanged")
        second = dict(self.refresh())
        self.assertFalse(second["firstCheck"])
        self.assertFalse(second["contentChanged"])
        self.body = b"changed official body"
        changed = dict(self.refresh())
        self.assertTrue(changed["contentChanged"])
        self.assertEqual(changed["changeCount"], 1)
        self.failure = "Source returned HTTP 403"
        failed = self.refresh()
        self.assertEqual(failed["status"], "error")
        self.assertIsNone(failed["contentChanged"])
        self.assertEqual(failed["sha256"], changed["sha256"])
        self.assertEqual(failed["lastSuccessAt"], changed["lastSuccessAt"])
        self.assertEqual((Path(self.directory.name) / "snapshots" / f"{self.source_id}.body").read_bytes(), b"changed official body")

    def test_unknown_ids_and_arbitrary_url_cannot_trigger_network(self):
        for data in [{"sourceIds": ["https://127.0.0.1/"]}, {"url": "https://source.example"}, {"sourceIds": "all"}, {"scope": "unknown"}]:
            with self.subTest(data=data):
                self.assertEqual(self.request("POST", "/api/refresh", data)[0], 400)
        self.assertEqual(self.calls, [])

    def test_csrf_and_dns_rebinding_host_headers_are_rejected(self):
        for headers in [{"Origin": "https://evil.example"}, {"Host": "evil.example"}, {"Sec-Fetch-Site": "cross-site"}]:
            with self.subTest(headers=headers):
                self.assertEqual(self.request("POST", "/api/refresh", {"sourceIds": [self.source_id]}, headers)[0], 403)
        self.assertEqual(self.calls, [])

    def test_monitor_requires_reasonable_intervals_and_explicit_boolean(self):
        for data in [{"enabled": "true"}, {"enabled": True, "intervalSeconds": 1}, {"enabled": True, "intervalSeconds": 60}, {"enabled": True, "intervalSeconds": float("nan")}]:
            with self.subTest(data=data):
                self.assertEqual(self.request("POST", "/api/monitor", data)[0], 400)
        status, result = self.request("POST", "/api/monitor", {"enabled": True, "intervalSeconds": 60, "sourceIds": [self.source_id]})
        self.assertEqual(status, 200)
        self.assertTrue(result["enabled"])
        self.assertEqual(self.request("POST", "/api/monitor", {"enabled": False})[0], 200)
        self.assertFalse(self.service.status()["monitor"]["enabled"])

    def test_static_traversal_and_unknown_api_are_not_served(self):
        for path in ["/%2e%2e/package.json", "/.git/config", "/api/not-real"]:
            with self.subTest(path=path):
                self.assertEqual(self.request("GET", path)[0], 404)

    def test_concurrent_static_asset_burst_survives_a_busy_accept_loop(self):
        root = Path(self.directory.name) / "burst-project"
        (root / "dist/assets").mkdir(parents=True)
        body = b"verified-static-asset" * 8192
        (root / "dist/assets/test.js").write_bytes(body)
        server = LocalHTTPServer(("127.0.0.1", 0), make_handler(SimpleNamespace(root=root)))
        gate = threading.Barrier(49)

        def load_asset(_):
            gate.wait(timeout=5)
            connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=2)
            try:
                connection.request("GET", "/assets/test.js")
                response = connection.getresponse()
                return response.status, response.read()
            finally:
                connection.close()

        thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.01), daemon=True)
        try:
            with ThreadPoolExecutor(max_workers=48) as pool:
                futures = [pool.submit(load_asset, index) for index in range(48)]
                gate.wait(timeout=5)
                # Reproduce browser connection bursts while the accept loop is
                # briefly occupied, without depending on machine CPU speed.
                time.sleep(0.1)
                thread.start()
                self.assertEqual([future.result() for future in futures], [(200, body)] * 48)
        finally:
            if thread.is_alive():
                server.shutdown()
                thread.join(timeout=2)
            server.server_close()

    def test_saved_states_restore_without_promoting_interrupted_work_to_success(self):
        self.refresh()
        self.service.states[self.source_id]["status"] = "checking"
        self.service.save_state()
        restored = SourceService(ROOT, cache=Path(self.directory.name), fetch=self.service.fetch)
        try:
            self.assertEqual(restored.states[self.source_id]["status"], "error")
            self.assertTrue(restored.states[self.source_id]["lastSuccessAt"])
        finally:
            restored.close()

    def test_malformed_saved_state_does_not_prevent_startup_or_override_fixed_source_identity(self):
        for payload in [[], {"states": []}, {"states": {self.source_id: {"status": "wrong", "url": "https://evil.example", "changeCount": "invalid"}}}]:
            with self.subTest(payload=payload):
                (Path(self.directory.name) / "state.json").write_text(json.dumps(payload))
                restored = SourceService(ROOT, cache=Path(self.directory.name), fetch=self.service.fetch)
                try:
                    result = restored.public_source(restored.by_id[self.source_id])
                    self.assertEqual(result["url"], restored.by_id[self.source_id]["url"])
                    self.assertIsInstance(restored.status()["counts"]["changed"], int)
                finally:
                    restored.close()

    def test_disk_and_cache_limits_preserve_previous_snapshot(self):
        self.refresh()
        target = Path(self.directory.name) / "snapshots" / f"{self.source_id}.body"
        before = target.read_bytes()
        with mock.patch("backend.service.shutil.disk_usage", return_value=mock.Mock(free=0)):
            state = self.refresh()
        self.assertEqual(state["status"], "error")
        self.assertIn("disk space", state["error"])
        self.assertEqual(target.read_bytes(), before)
        with mock.patch("backend.service.MAX_CACHE_BYTES", 1):
            state = self.refresh()
        self.assertEqual(state["status"], "error")
        self.assertIn("cache reached", state["error"])
        self.assertEqual(target.read_bytes(), before)

    def test_reviewed_large_page_fetch_uses_its_budget_without_relaxing_other_sources(self):
        source = next(row for row in self.service.sources if row["url"] == "https://mls-bench.com/")
        self.source_id = source["id"]
        body = b"x" * (DEFAULT_RESPONSE_BYTES + 1)
        calls = []

        def retrieve(url, hosts, max_bytes=DEFAULT_RESPONSE_BYTES):
            calls.append((url, max_bytes))
            return {"body": body, "finalUrl": url, "httpStatus": 200, "contentType": "text/html"}

        self.service.fetch = retrieve
        state = self.refresh()
        self.assertEqual(state["status"], "unchanged")
        self.assertEqual(state["bytes"], len(body))
        self.assertEqual(calls, [(source["url"], MAX_REVIEWED_RESPONSE_BYTES)])
        self.source_id = next(row["id"] for row in self.service.sources if row["kind"] == "benchmark" and "maxBytes" not in row)
        state = self.refresh()
        self.assertEqual(state["status"], "error")
        self.assertIn("byte limit", state["error"])
        self.assertEqual(calls[-1][1], DEFAULT_RESPONSE_BYTES)

    def test_event_history_is_bounded(self):
        with self.service.lock:
            for _ in range(300):
                self.service.emit("test")
        self.assertEqual(len(self.service.events), 250)

    def test_completed_refresh_cursor_survives_restart(self):
        self.refresh()
        observed = self.service.status()["events"][-1]
        self.assertEqual(observed["type"], "refresh-completed")
        cache = Path(self.directory.name)
        saved = json.loads((cache / "state.json").read_bytes())
        self.assertEqual(saved["lastEventId"], observed["id"])
        restored = SourceService(ROOT, cache=cache, fetch=self.service.fetch)
        self.addCleanup(restored.close)
        self.assertEqual(restored.status()["lastEventId"], observed["id"])
        restored.set_monitor({"enabled": False, "sourceIds": [self.source_id]})
        self.assertGreater(restored.status()["events"][-1]["id"], observed["id"])

    def test_uncheckpointed_events_are_never_reused_after_restart(self):
        cache = Path(self.directory.name)
        # A process stops after a monitoring change was visible, before a
        # refresh had an opportunity to checkpoint its final source states.
        self.service.set_monitor({"enabled": False, "sourceIds": [self.source_id]})
        observed = self.service.status()["lastEventId"]
        restored = SourceService(ROOT, cache=cache, fetch=self.service.fetch)
        self.addCleanup(restored.close)
        self.assertGreaterEqual(restored.status()["lastEventId"], observed)
        restored.set_monitor({"enabled": False, "sourceIds": [self.source_id]})
        self.assertGreater(restored.status()["events"][-1]["id"], observed)

    def test_legacy_checkpoint_allows_for_the_completion_readers_already_saw(self):
        cache = Path(self.directory.name)
        (cache / "state.json").write_text(json.dumps({"schemaVersion": 1, "states": {}, "lastEventId": 20}))
        restored = SourceService(ROOT, cache=cache, fetch=self.service.fetch)
        self.addCleanup(restored.close)
        restored.set_monitor({"enabled": False, "sourceIds": [self.source_id]})
        self.assertGreater(restored.status()["lastEventId"], 21)

    def test_events_wait_for_a_writable_cursor_then_resume(self):
        with mock.patch("backend.service.atomic_write", side_effect=OSError("Volume is full")):
            self.service.set_monitor({"enabled": False, "sourceIds": [self.source_id]})
        paused = self.service.status()
        self.assertEqual((paused["lastEventId"], paused["events"]), (0, []))
        self.assertIn("Volume is full", paused["eventStreamError"])
        self.service.set_monitor({"enabled": False, "sourceIds": [self.source_id]})
        healthy = self.service.status()
        self.assertIsNone(healthy["eventStreamError"])
        self.assertEqual(healthy["events"][0]["id"], 1)

    def test_empty_and_old_price_caches_cannot_hide_new_official_ledger_identities(self):
        temporary_root = Path(self.directory.name) / "project"
        target = temporary_root / "data/pricing/models.json"
        target.parent.mkdir(parents=True)
        base = {"asOf": "2026-09-12", "models": [{"modelId": "a", "provider": "A", "sourceUrl": "https://a.example/pricing", "input": 2, "verifiedAt": "2026-09-12T10:00:00Z"}, {"modelId": "b", "provider": "B", "sourceUrl": "https://b.example/pricing", "input": None, "verifiedAt": None}]}
        target.write_text(json.dumps(base))
        self.service.root = temporary_root
        cache = Path(self.directory.name) / "prices.json"
        cache.write_text(json.dumps({"asOf": None, "models": []}))
        self.assertEqual(self.service.prices()["models"], base["models"])
        older = {**base["models"][0], "input": 1, "verifiedAt": "2026-09-12T09:00:00Z"}
        cache.write_text(json.dumps({"models": [older]}))
        self.assertEqual(self.service.prices()["models"], base["models"])
        newer_wrong_source = {**older, "input": 9, "sourceUrl": "https://old.example/pricing", "verifiedAt": "2026-09-12T11:00:00Z"}
        cache.write_text(json.dumps({"models": [newer_wrong_source]}))
        self.assertEqual(self.service.prices()["models"], base["models"])
        newer = {**base["models"][0], "input": 3, "verifiedAt": "2026-09-12T11:00:00Z"}
        cache.write_text(json.dumps({"models": [newer]}))
        self.assertEqual(self.service.prices()["models"], [newer, base["models"][1]])

    def test_pricing_parse_updates_values_and_failure_marks_retained_values_stale(self):
        source = next(row for row in self.service.sources if row["kind"] == "pricing" and row.get("modelIds"))
        self.source_id = source["id"]
        model_id = source["modelIds"][0]
        initial = {"asOf": "2026-09-12", "models": [{"modelId": model_id, "sourceUrl": source["url"], "provider": source["pricingSource"]["provider"], "input": 1.0, "output": 2.0, "cachedInput": None, "verifiedAt": "2026-09-12T23:00:00Z", "freshness": {"status": "snapshot"}}]}
        path = Path(self.directory.name) / "prices.json"
        path.write_text(json.dumps(initial))

        def parse(source, body, content_type, ledger, condition_documents=None):
            updated = json.loads(json.dumps(ledger))
            model = next(model for model in updated["models"] if model["modelId"] == model_id)
            model.update({"input": 3.0, "stale": False, "freshness": {"status": "fresh", "checkedAt": now(), "lastSuccessAt": now()}})
            return updated

        module = SimpleNamespace(parse_prices=parse)
        with mock.patch.dict(sys.modules, {"backend.pricing": module}):
            self.refresh()
        _, payload = self.request("GET", "/api/prices")
        updated = next(model for model in payload["models"] if model["modelId"] == model_id)
        self.assertEqual(updated["input"], 3.0)
        self.assertEqual(updated["freshness"]["status"], "fresh")
        self.failure = "Source returned HTTP 429"
        self.refresh()
        _, payload = self.request("GET", "/api/prices")
        stale = next(model for model in payload["models"] if model["modelId"] == model_id)
        self.assertEqual(stale["input"], 3.0)
        self.assertTrue(stale["stale"])
        self.assertEqual(stale["freshness"]["status"], "stale")
        self.assertIn("429", stale["freshness"]["error"])

    def test_previous_adapter_cache_needs_current_billing_condition_verification(self):
        source = next(row for row in self.service.sources if row.get("pricingSource", {}).get("id") == "openai-api-pricing")
        base = next(row for row in json.loads((ROOT / "data/pricing/models.json").read_text())["models"] if row["modelId"] == "gpt-6-astra")
        previous = {**base, "input": 99.0, "adapterVersion": 1, "verifiedAt": now(),
                    "freshness": {"status": "fresh", "lastSuccessAt": now()}}
        path = Path(self.directory.name) / "prices.json"
        path.write_text(json.dumps({"models": [previous]}))
        retained = next(row for row in self.service.prices()["models"] if row["modelId"] == base["modelId"])
        self.assertEqual(retained["input"], 99.0)
        self.assertTrue(retained["stale"])
        self.assertIn("billing conditions", retained["freshness"]["error"])
        current = {**previous, "adapterVersion": 2, "stale": False,
                   "conditionsSources": [{"url": dependency["url"], "modelIds": dependency["modelIds"]}
                                         for dependency in self.service.pricing_dependencies[source["id"]]]}
        path.write_text(json.dumps({"models": [current]}))
        updated = next(row for row in self.service.prices()["models"] if row["modelId"] == base["modelId"])
        self.assertEqual(updated["input"], 99.0)
        self.assertFalse(updated["stale"])
        self.assertEqual(updated["freshness"]["status"], "fresh")

    def test_price_verification_expires_without_discarding_verified_values(self):
        temporary_root = Path(self.directory.name) / "project"
        target = temporary_root / "data/pricing/models.json"
        target.parent.mkdir(parents=True)
        self.service.root = temporary_root
        model = {"modelId": "ttl-fixture", "provider": "Fixture", "sourceUrl": "https://example.com/pricing",
                 "priceStatus": "verified", "input": 2.0, "output": 10.0, "verifiedAt": "2026-09-19T12:00:00Z"}
        target.write_text(json.dumps({"models": [model]}))
        with mock.patch("backend.service.now", return_value="2026-09-20T12:00:00+00:00"):
            self.assertEqual(self.service.prices()["models"][0], model)
        with mock.patch("backend.service.now", return_value="2026-09-20T12:00:01+00:00"):
            expired = self.service.prices()["models"][0]
        self.assertTrue(expired["stale"])
        self.assertEqual(expired["priceStatus"], "verified")
        self.assertEqual(expired["verifiedAt"], model["verifiedAt"])
        self.assertEqual((expired["input"], expired["output"]), (2.0, 10.0))
        self.assertEqual(expired["freshness"]["reason"], "verification-age")
        self.assertEqual(json.loads(target.read_text())["models"][0], model)

        cache = Path(self.directory.name) / "prices.json"
        recent = {**model, "input": 3.0, "verifiedAt": "2026-09-20T11:00:00Z", "stale": False,
                  "freshness": {"status": "fresh", "lastSuccessAt": "2026-09-20T11:00:00Z"}}
        cache.write_text(json.dumps({"models": [recent]}))
        with mock.patch("backend.service.now", return_value="2026-09-20T12:00:01+00:00"):
            self.assertEqual(self.service.prices()["models"][0], recent)

    def test_invalid_price_times_are_stale_and_acquisition_errors_remain_visible(self):
        temporary_root = Path(self.directory.name) / "project"
        target = temporary_root / "data/pricing/models.json"
        target.parent.mkdir(parents=True)
        self.service.root = temporary_root
        for verified_at in [None, "invalid", "2026-09-20T11:00:00", "2026-09-21T00:00:00Z"]:
            model = {"modelId": "ttl-fixture", "priceStatus": "verified", "input": 2.0, "verifiedAt": verified_at}
            target.write_text(json.dumps({"models": [model]}))
            with self.subTest(verified_at=verified_at), mock.patch("backend.service.now", return_value="2026-09-20T12:00:00+00:00"):
                result = self.service.prices()["models"][0]
                self.assertTrue(result["stale"])
                self.assertIn("no valid verification time", result["freshness"]["error"])
        failed = {**model, "verifiedAt": "2026-09-12T00:00:00Z", "stale": True,
                  "freshness": {"status": "stale", "error": "Official source returned HTTP 429"}}
        unpriced = {"modelId": "no-rate", "priceStatus": "unavailable", "verifiedAt": None, "input": None}
        target.write_text(json.dumps({"models": [failed, unpriced]}))
        self.assertEqual(self.service.prices()["models"], [failed, unpriced])

    def test_billing_dependencies_are_fetched_outside_lock_and_required_for_fresh_prices(self):
        source = next(row for row in self.service.sources if row["kind"] == "pricing" and row.get("modelIds"))
        self.source_id = source["id"]
        dependency = {"id": "pricing-condition-regression", "url": "https://www.openai.com/fixed-conditions", "modelIds": source["modelIds"]}
        self.service.pricing_dependencies[self.source_id] = [dependency]
        dependency_body = b"fresh billing conditions"
        dependency_failure = False
        calls = []

        def retrieve(url, hosts):
            self.assertFalse(self.service.lock._is_owned())
            calls.append(url)
            if url == dependency["url"] and dependency_failure:
                raise ValueError("condition page unavailable")
            return {"body": dependency_body if url == dependency["url"] else self.body,
                    "finalUrl": url, "httpStatus": 200, "contentType": "text/html"}

        def parse(original, body, content_type, ledger, condition_documents=None):
            self.assertEqual(set(condition_documents), {dependency["url"]})
            document = condition_documents[dependency["url"]]
            self.assertEqual(document["body"], dependency_body)
            self.assertTrue(document["checkedAt"])
            self.assertEqual(document["finalUrl"], dependency["url"])
            return ledger

        self.service.fetch = retrieve
        parser = mock.Mock(side_effect=parse)
        with mock.patch.dict(sys.modules, {"backend.pricing": SimpleNamespace(parse_prices=parser)}):
            first = self.refresh()
            self.assertEqual(first["pricingStatus"], "fresh")
            target = Path(self.directory.name) / "snapshots" / f"{dependency['id']}.body"
            self.assertEqual(target.read_bytes(), dependency_body)
            dependency_failure = True
            second = self.refresh()
        self.assertEqual(calls, [source["url"], dependency["url"], source["url"], dependency["url"]])
        parser.assert_called_once()
        self.assertEqual(second["status"], "unchanged")
        self.assertEqual(second["pricingStatus"], "stale")
        self.assertIn("Required billing-condition source", second["pricingError"])
        self.assertEqual(target.read_bytes(), dependency_body)
        self.assertEqual(first["sha256"], second["sha256"])

    def assert_partition(self, counts):
        by_status = counts["byStatus"]
        self.assertEqual(set(by_status), {"pending", "checking", "unchanged", "changed", "error"})
        self.assertTrue(all(type(value) is int and value >= 0 for value in by_status.values()))
        self.assertEqual(sum(by_status.values()), counts["total"])
        return by_status

    def test_status_partitions_every_source_by_its_current_state_at_rest_and_mid_refresh(self):
        status, result = self.request("GET", "/api/status")
        self.assertEqual(status, 200)
        by_status = self.assert_partition(result["counts"])
        self.assertEqual(by_status["pending"], len(self.service.sources))
        ids = [row["id"] for row in self.service.sources if row["kind"] == "benchmark"][:3]
        entered, release = threading.Semaphore(0), threading.Event()
        original = self.service.fetch

        def held(url, hosts, **limits):
            entered.release()
            release.wait(5)
            return original(url, hosts)

        self.service.fetch = held
        self.addCleanup(release.set)
        self.assertEqual(self.request("POST", "/api/refresh", {"sourceIds": ids})[0], 202)
        # The pool runs two fetches at once; both are held, so two sources are checking now.
        for _ in range(2):
            self.assertTrue(entered.acquire(timeout=5))
        _, result = self.request("GET", "/api/status")
        self.assertTrue(result["refresh"]["running"])
        by_status = self.assert_partition(result["counts"])
        self.assertEqual(by_status["checking"], 2)
        self.assertEqual(by_status["pending"], len(self.service.sources) - 2)
        release.set()
        deadline = time.monotonic() + 5
        while self.service.status()["running"] and time.monotonic() < deadline:
            time.sleep(0.01)
        by_status = self.assert_partition(self.service.status()["counts"])
        self.assertEqual(by_status["checking"], 0)
        self.assertEqual(by_status["unchanged"], 3)
        self.assertEqual(by_status["pending"], len(self.service.sources) - 3)

    def test_registry_totals_exclude_the_separate_availability_feed(self):
        registered_id = self.source_id
        self.refresh()
        _, before = self.request("GET", "/api/status")
        _, listing = self.request("GET", "/api/sources?kind=availability")
        self.source_id = next(source["id"] for source in listing["sources"]
                              if source["availabilitySource"]["id"] == "anthropic-deprecations-md")
        self.body = (ROOT / "tests/fixtures/availability/anthropic-model-deprecations-2026-10-22.md").read_bytes()
        self.assertEqual(self.refresh()["status"], "unchanged")
        self.body += b"\n"
        self.assertEqual(self.refresh()["status"], "changed")
        self.failure = "Source temporarily unavailable"
        self.assertEqual(self.refresh()["status"], "error")

        _, after = self.request("GET", "/api/status")
        self.assertEqual(after["counts"], before["counts"])
        _, availability = self.request("GET", "/api/sources?kind=availability")
        observed = next(source for source in availability["sources"] if source["id"] == self.source_id)
        self.assertEqual((observed["status"], observed["changeCount"]), ("error", 1))

        self.source_id = registered_id
        self.refresh()
        _, after_registered_failure = self.request("GET", "/api/status")
        self.assertEqual(after_registered_failure["counts"]["errors"], 1)
        self.assertEqual(after_registered_failure["counts"]["byStatus"]["error"], 1)

    def test_status_partition_counts_the_last_result_not_the_ever_changed_counter(self):
        self.refresh()
        self.body = b"changed official body"
        self.refresh()
        counts = self.service.status()["counts"]
        self.assertEqual(self.assert_partition(counts)["changed"], 1)
        self.refresh()
        counts = self.service.status()["counts"]
        by_status = self.assert_partition(counts)
        # Changed once since its baseline, but its current state is unchanged.
        self.assertEqual(counts["changed"], 1)
        self.assertEqual(by_status["changed"], 0)
        self.assertEqual(by_status["unchanged"], 1)
        self.failure = "Source returned HTTP 403"
        self.refresh()
        by_status = self.assert_partition(self.service.status()["counts"])
        self.assertEqual(by_status["error"], 1)
        self.assertEqual(by_status["unchanged"], 0)

    def test_a_failed_source_check_is_never_reported_as_age_alone(self):
        source = next(row for row in self.service.sources if row["kind"] == "pricing" and row.get("modelIds"))
        self.source_id = source["id"]
        model_id = source["modelIds"][0]
        # Its billing conditions were checked by the current adapter, so age is its only problem here.
        conditions = [{"url": dependency["url"], "modelIds": dependency["modelIds"]}
                      for dependencies in self.service.pricing_dependencies.values()
                      for dependency in dependencies if model_id in dependency["modelIds"]]
        temporary_root = Path(self.directory.name) / "project"
        target = temporary_root / "data/pricing/models.json"
        target.parent.mkdir(parents=True)
        self.service.root = temporary_root
        model = {"modelId": model_id, "sourceUrl": source["url"], "provider": source["pricingSource"]["provider"],
                 "priceStatus": "verified", "input": 5.0, "output": 25.0, "verifiedAt": "2026-09-12T09:44:45+00:00",
                 "adapterVersion": 2, "conditionsSources": conditions}
        target.write_text(json.dumps({"models": [model]}))
        # Old and otherwise sound: stale for its age alone, and the service says so.
        aged = self.service.prices()["models"][0]
        self.assertEqual(aged["freshness"]["reason"], "verification-age")
        # An earlier service wrote that age-only reason into the cache, and the source's own check
        # then failed. The failure replaces the reason; it is never reported under it.
        cache = Path(self.directory.name) / "prices.json"
        cache.write_text(json.dumps({"models": [aged]}))
        with self.service.lock:
            self.service.states[source["id"]] = {"status": "error", "pricingStatus": "stale", "lastCheckedAt": "2026-09-30T05:15:03+00:00",
                                                 "error": "Source returned HTTP 403", "pricingError": "Source returned HTTP 403"}
        failed = self.service.prices()["models"][0]
        self.assertTrue(failed["stale"])
        self.assertNotIn("reason", failed["freshness"])
        self.assertEqual(failed["freshness"]["error"], "Source returned HTTP 403")
        self.assertEqual(failed["freshness"]["checkedAt"], "2026-09-30T05:15:03+00:00")
        self.assertEqual((failed["input"], failed["output"]), (5.0, 25.0))
        # A fetch of that source failing now writes the failure, not the age-only reason, to the cache.
        with self.service.lock:
            self.service.states.pop(source["id"], None)
        cache.write_text(json.dumps({"models": [aged]}))
        self.failure = "Source returned HTTP 403"
        self.refresh()
        written = json.loads(cache.read_text())["models"][0]
        self.assertNotIn("reason", written["freshness"])
        self.assertIn("403", written["freshness"]["error"])
        self.assertEqual((written["input"], written["output"]), (5.0, 25.0))

    def test_unsupported_price_layout_does_not_invent_numeric_values(self):
        source = next(row for row in self.service.sources if row["kind"] == "pricing" and row.get("modelIds"))
        self.source_id = source["id"]
        model_id = source["modelIds"][0]
        ledger = {"models": [{"modelId": model_id, "sourceUrl": source["url"], "provider": source["pricingSource"]["provider"], "verifiedAt": "2026-09-12T23:00:00Z", "input": None, "output": None}]}
        (Path(self.directory.name) / "prices.json").write_text(json.dumps(ledger))
        module = SimpleNamespace(parse_prices=mock.Mock(side_effect=ValueError("Official price table layout changed")))
        with mock.patch.dict(sys.modules, {"backend.pricing": module}):
            state = self.refresh()
        self.assertEqual(state["status"], "unchanged")
        self.assertEqual(state["pricingStatus"], "stale")
        stale = next(model for model in self.service.prices()["models"] if model["modelId"] == model_id)
        self.assertIsNone(stale["input"])
        self.assertEqual(stale["freshness"]["status"], "stale")


class AvailabilityServiceTests(unittest.TestCase):
    """GET /api/availability and the availability source kind (SPEC §6.4, D-11). No network."""

    # The same live service harness, without re-running the registry tests.
    setUp, close, request, refresh = SourceHTTPTests.setUp, SourceHTTPTests.close, SourceHTTPTests.request, SourceHTTPTests.refresh

    DOC = (ROOT / "tests/fixtures/availability/anthropic-model-deprecations-2026-10-22.md").read_bytes()

    def test_availability_sources_stay_out_of_the_fixed_registry(self):
        stored = json.loads((ROOT / "data/live/source-registry.json").read_text())
        self.assertEqual(stored["registryVersion"], self.service.registry_version)
        self.assertFalse(any(source["kind"] == "availability" for source in self.service.sources))
        status, listed = self.request("GET", "/api/sources?kind=availability&limit=100")
        self.assertEqual(status, 200)
        self.assertGreater(listed["total"], 0)
        self.assertTrue(all(source["kind"] == "availability" for source in listed["sources"]))
        _, everything = self.request("GET", "/api/sources?limit=5000")
        self.assertEqual(everything["total"], len(self.service.sources))

    def test_baseline_is_served_with_every_committed_row(self):
        status, payload = self.request("GET", "/api/availability")
        self.assertEqual(status, 200)
        committed = json.loads((ROOT / "data/availability/status.json").read_text())
        self.assertEqual(len(payload["rows"]), len(committed["rows"]))
        haiku = next(row for row in payload["rows"] if row["key"] == "anthropic:claude-3-haiku-20240307")
        self.assertEqual((haiku["status"], haiku["retirementDate"]), ("retired", "2026-04-20"))
        self.assertIsNone(haiku["localObservation"])

    def test_a_local_check_overlays_without_changing_status_or_data(self):
        data_before = {path.name: path.read_bytes() for path in (ROOT / "data/availability").iterdir() if path.is_file()}
        self.body = self.DOC
        self.source_id = "availability-anthropic-deprecations-md"
        state = self.refresh()
        self.assertEqual(state["status"], "unchanged", state)
        _, payload = self.request("GET", "/api/availability")
        haiku = next(row for row in payload["rows"] if row["key"] == "anthropic:claude-3-haiku-20240307")
        self.assertEqual(haiku["status"], "retired")
        self.assertEqual(haiku["localObservation"]["status"], "retired")
        self.assertTrue(payload["checks"]["sources"]["anthropic-deprecations-md"]["checkedLocally"])
        self.assertEqual({path.name: path.read_bytes() for path in (ROOT / "data/availability").iterdir() if path.is_file()}, data_before)

    def test_a_changed_layout_is_a_local_source_error(self):
        self.body = b"# Model deprecations\n\nNo table here."
        self.source_id = "availability-anthropic-deprecations-md"
        state = self.refresh()
        self.assertEqual(state["status"], "error")
        self.assertIn("layout", state["error"])

    def test_a_local_fetch_failure_shows_in_the_checks(self):
        self.body = self.DOC
        self.source_id = "availability-anthropic-deprecations-md"
        self.refresh()
        self.failure = "Connection refused"
        state = self.refresh()
        self.assertEqual(state["status"], "error")
        _, payload = self.request("GET", "/api/availability")
        entry = payload["checks"]["sources"]["anthropic-deprecations-md"]
        self.assertEqual((entry["status"], entry["checkedLocally"]), ("error", True))
        self.assertIn("Connection refused", entry["error"])
        # The last success this machine saw is kept, and no earlier observation is passed off as new.
        self.assertTrue(entry["lastSuccessAt"])
        self.assertTrue(entry["failingSince"])
        haiku = next(row for row in payload["rows"] if row["key"] == "anthropic:claude-3-haiku-20240307")
        self.assertIsNone(haiku["localObservation"])

    def test_rows_go_stale_after_48_hours_of_source_failure(self):
        from backend import availability as av
        moment = datetime(2026, 11, 5, tzinfo=timezone.utc)
        checks = {"sources": {"s": {"provider": "Anthropic", "platform": "first-party-api", "enabled": True, "status": "error",
                                    "lastSuccessAt": "2026-11-02T00:00:00Z", "failingSince": "2026-11-03T00:00:00Z"}}}
        self.assertEqual(av.stale_sources(checks, "Anthropic", "first-party-api", moment), ["s"])
        checks["sources"]["s"]["lastSuccessAt"] = "2026-11-04T00:00:00Z"
        self.assertEqual(av.stale_sources(checks, "Anthropic", "first-party-api", moment), [])
        self.assertEqual(av.stale_sources(checks, "Anthropic", "vertex", moment), [])


if __name__ == "__main__":
    unittest.main()
