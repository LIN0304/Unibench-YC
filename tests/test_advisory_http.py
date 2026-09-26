"""Exercise advisory contracts through the real loopback HTTP boundary."""
import copy
import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest import mock

from backend.advisory import example_request
from backend.advisory import AdvisoryEvidenceUnavailable
from backend.service import LocalHTTPServer, SourceService, make_handler

ROOT = Path(__file__).resolve().parents[1]


class AdvisoryHTTPTests(unittest.TestCase):
    def setUp(self):
        self.cache = tempfile.TemporaryDirectory()
        self.addCleanup(self.cache.cleanup)
        def forbidden_fetch(*args, **kwargs):
            raise AssertionError("An advisory must not fetch or invoke a provider")
        self.service = SourceService(ROOT, cache=self.cache.name, fetch=forbidden_fetch)
        self.server = LocalHTTPServer(("127.0.0.1", 0), make_handler(self.service))
        threading.Thread(target=lambda: self.server.serve_forever(poll_interval=.01), daemon=True).start()
        self.addCleanup(self.close)

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.service.close()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, None if body is None else json.dumps(body),
                           {"Content-Type": "application/json", **(headers or {})})
        response = connection.getresponse()
        result = response.status, json.loads(response.read())
        connection.close()
        return result

    def test_contract_and_real_evidence_proposal_leave_source_service_unchanged(self):
        status, contract = self.request("GET", "/api/advisory/contracts")
        self.assertEqual(status, 200)
        self.assertEqual(len(contract["routers"]), 6)
        self.assertEqual(contract["jev"]["status"], "disabled")
        before = copy.deepcopy(self.service.states)
        status, result = self.request("POST", "/api/advisory/propose", contract["exampleRequest"])
        self.assertEqual(status, 200, result)
        self.assertEqual(result["status"], "proposed")
        self.assertEqual(result["evidence"][0]["id"], "weirdml-v2")
        self.assertEqual(result["qualityEstimate"]["state"], "unknown")
        self.assertFalse(result["authorityGranted"])
        self.assertFalse(result["executionPerformed"])
        self.assertEqual(result["externalCallsMade"], 0)
        self.assertEqual(self.service.states, before)
        self.assertFalse(self.service.refresh["running"])
        self.assertEqual(list(Path(self.cache.name).iterdir()), [])

    def test_unknown_evidence_abstains_instead_of_becoming_a_zero_score(self):
        status, result = self.request("POST", "/api/advisory/propose", example_request("missing-reference"))
        self.assertEqual(status, 200, result)
        self.assertEqual(result["status"], "abstained")
        self.assertIsNone(result["proposal"]["candidateId"])
        self.assertIsNone(result["proposal"]["confidence"])
        self.assertEqual(result["unknownEvidenceIds"], ["missing-reference"])

    def test_bad_requests_are_400_and_do_not_break_following_requests(self):
        for change in ({"schemaVersion": 2}, {"router": "execute"}, {"apiKey": "not-a-real-key"},
                       {"policy": {"maxCostUSD": 10 ** 1000}}):
            request = example_request()
            if "policy" in change:
                request["policy"].update(change["policy"])
            else:
                request.update(change)
            status, result = self.request("POST", "/api/advisory/propose", request)
            self.assertEqual(status, 400, result)
            self.assertIn("error", result)
        self.assertEqual(self.request("GET", "/api/status")[0], 200)

    def test_same_origin_and_json_boundaries_apply_to_new_route(self):
        self.assertEqual(self.request("POST", "/api/advisory/propose", example_request(),
                                     {"Origin": "https://untrusted.example"})[0], 403)
        self.assertEqual(self.request("POST", "/api/advisory/propose", example_request(),
                                     {"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.request("POST", "/api/advisory/propose", {"large": "x" * 132000})[0], 413)
        self.assertEqual(self.request("POST", "/api/refresh", {"router": "evidence-review"})[0], 400)

    def test_semantic_pilot_and_disabled_jev_are_distinct(self):
        request = {"schemaVersion": 1, "provider": "local-rules", "question": "document_kind", "evidenceId": "weirdml-v2"}
        status, result = self.request("POST", "/api/advisory/review", request)
        self.assertEqual(status, 200, result)
        self.assertEqual(result["status"], "abstain")
        self.assertEqual(result["answers"]["document_kind"]["choice"], "insufficient_evidence")
        request["provider"] = "jev"
        status, disabled = self.request("POST", "/api/advisory/review", request)
        self.assertEqual(status, 200, disabled)
        self.assertEqual(disabled["status"], "disabled")
        self.assertIsNone(disabled["answers"])
        self.assertEqual(disabled["externalCallsMade"], 0)

    def test_unavailable_repository_evidence_is_an_operational_503(self):
        with mock.patch("backend.advisory.load_evidence_catalog", side_effect=AdvisoryEvidenceUnavailable("private internal path")):
            for path, request in (("/api/advisory/propose", example_request()),
                                  ("/api/advisory/review", {"schemaVersion": 1, "provider": "local-rules", "question": "document_kind", "evidenceId": "weirdml-v2"})):
                status, result = self.request("POST", path, request)
                self.assertEqual(status, 503, result)
                self.assertEqual(result, {"error": "Advisory evidence catalog unavailable"})
        self.assertEqual(self.request("GET", "/api/status")[0], 200)


if __name__ == "__main__":
    unittest.main()
