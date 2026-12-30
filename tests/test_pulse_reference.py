"""Provenance and deterministic reconstruction contracts for the original Pulse UI."""

import contextlib
from copy import deepcopy
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("pulse_generator_test", ROOT / "scripts/build-pulse-reference.py")
pulse = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pulse)


class PulseReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = pulse.REFERENCE.read_text()
        cls.original = pulse.embedded_json(cls.html, "snapshot-data")
        cls.current = pulse.merge_datasets([
            json.loads(path.read_text()) for path in sorted((ROOT / "data/scores").glob("*.json"))
        ])
        cls.files, cls.summary = pulse.build_payload(apply_hooks=False)
        cls.integrated = cls.files["pulse.html"].decode()
        cls.snapshot = pulse.embedded_json(cls.integrated, "snapshot-data")
        cls.registry = pulse.embedded_json(cls.integrated, "frontier-data")
        _, cls.held = pulse.without_held_names(
            cls.snapshot["models"], cls.current["models"], json.loads((ROOT / "data/availability/held.json").read_text()))

    def test_reference_is_byte_identical_to_recovered_source(self):
        self.assertEqual(self.files["reference.html"], pulse.REFERENCE.read_bytes())
        self.assertEqual(pulse.digest(self.files["reference.html"]), pulse.REFERENCE_SHA256)

    def test_the_committed_page_is_the_generated_page(self):
        # The build writes this file again, so an edit made only there is lost.
        generated, _ = pulse.build_payload()
        self.assertEqual((pulse.OUTPUT / "pulse.html").read_bytes(), generated["pulse.html"])

    def test_every_original_observation_is_preserved_exactly(self):
        self.assertEqual(len(self.original["observations"]), 1812)
        by_id = {row["id"]: row for row in self.snapshot["observations"]}
        for original in self.original["observations"]:
            self.assertEqual(by_id[original["id"]], original, original["id"])
        self.assertEqual(self.snapshot["observations"][:1812], self.original["observations"])

    def test_current_project_data_is_complete_and_resolves(self):
        for key in pulse.DATA_KEYS:
            self.assertEqual({r["id"] for r in self.snapshot[key]}, {r["id"] for r in self.current[key]})
        current_rows = {row["id"]: row for row in self.current["observations"]}
        for row in self.snapshot["observations"]:
            self.assertEqual(row, current_rows[row["id"]])
        self.assertEqual(self.summary["observations"], 2022)
        self.assertEqual(self.summary["numeric"], 1664)
        self.assertEqual(self.summary["nonnumeric"], 358)

    def test_original_manifest_provider_marks_and_provenance_are_preserved(self):
        # One company goes by another name now, and stands with the mark of its own site.
        marks, original = dict(self.snapshot["providerMarks"]), dict(self.original["providerMarks"])
        original.pop("SpaceXAI")
        self.assertEqual(marks.pop("SpaceXSI"), (pulse.ROOT / "public/company-marks/spacexsi.svg").read_text())
        self.assertEqual(marks, original)
        self.assertEqual(self.snapshot["manifest"]["originalSnapshot"], self.original["manifest"])
        self.assertEqual(self.snapshot["manifest"]["inputArchiveSha256"], self.original["manifest"]["inputArchiveSha256"])
        sources = {source["id"]: source for source in self.snapshot["sources"]}
        for source in self.original["sources"]:
            for field in ("url", "publishedAt", "rawPath", "sha256"):
                self.assertEqual(sources[source["id"]].get(field), source.get(field))

    def test_changed_original_cell_is_rejected(self):
        changed = deepcopy(self.current)
        original_id = self.original["observations"][0]["id"]
        next(row for row in changed["observations"] if row["id"] == original_id)["value"] = 999
        with self.assertRaisesRegex(ValueError, "Original observation changed"):
            pulse.integrated_snapshot(self.original, changed, [])

    def test_missing_original_cell_and_unresolved_new_cell_are_rejected(self):
        changed = deepcopy(self.current)
        identity = self.original["observations"][0]["id"]
        changed["observations"] = [row for row in changed["observations"] if row["id"] != identity]
        with self.assertRaisesRegex(ValueError, "Original observations identity is missing"):
            pulse.integrated_snapshot(self.original, changed, [])
        changed["observations"][0]["modelId"] = "not-a-model"
        with self.assertRaisesRegex(ValueError, "Unresolved observation modelId"):
            pulse.merge_datasets([changed])

    def test_no_unreviewed_original_specs_leak_into_current_registry(self):
        original_registry = pulse.embedded_json(self.html, "frontier-data")
        self.assertTrue(any(row["contextTokens"] for row in original_registry["models"]))
        # Models their makers have not opened to the public are not listed.
        count = len([row for row in json.loads((ROOT / "data/frontier/registry.json").read_text())["models"] if row["id"] not in self.held])
        self.assertTrue(self.held)
        self.assertEqual(len(self.registry["models"]), count)
        self.assertIn(f'<span>FRONTIER</span><b>{count:02d}</b><small>VERIFIED RELEASES</small>', self.integrated)
        for model in self.registry["models"]:
            self.assertIsNone(model["contextTokens"])
            self.assertIsNone(model["maxOutputTokens"])
            self.assertEqual(model["modalities"], [])
            self.assertEqual(model["capabilities"], [])
        deepseek = next(row for row in self.registry["models"] if row["id"] == "deepseek-v4-1-flash")
        self.assertEqual(len(deepseek["scoreModelIds"]), 9)
        self.assertNotIn("deepseek-v4-1-flash-base", deepseek["scoreModelIds"])

    def test_prices_retain_exact_source_currency_conditions_and_date(self):
        prices = {p["modelId"]: p for p in json.loads((ROOT / "data/pricing/models.json").read_text())["models"]}
        for model in self.registry["models"]:
            price = prices.get(model["id"])
            self.assertEqual(model["pricing"], price)
            if price is None:
                self.assertIsNone(model["inputUSDPerMTok"])
                self.assertIsNone(model["outputUSDPerMTok"])
                self.assertIsNone(model["pricingSourceUrl"])
                continue
            self.assertEqual(model["pricingSourceUrl"], price.get("sourceUrl"))
            self.assertEqual(model["pricingConditions"], price.get("conditions"))
            self.assertEqual(model["pricingVerifiedAt"], price.get("verifiedAt"))
            if price.get("priceStatus") != "verified" or price.get("currency") != "USD" or price.get("stale"):
                self.assertIsNone(model["inputUSDPerMTok"])
                self.assertIsNone(model["outputUSDPerMTok"])
            else:
                self.assertEqual(model["inputUSDPerMTok"], price.get("input"))
                self.assertEqual(model["outputUSDPerMTok"], price.get("output"))

    def test_a_model_not_open_to_the_public_keeps_its_numbers_but_not_its_name(self):
        names = {model["id"]: model["name"] for model in self.snapshot["models"]}
        for model in self.current["models"]:
            if model["id"] in self.held:
                self.assertRegex(names[model["id"]], r"^Not public yet \((Anthropic|Google|OpenAI) [A-Z]\)$")
            else:
                self.assertEqual(names[model["id"]], model["name"])
        self.assertIn("claude-mythos-5-1", self.held)
        self.assertNotIn("claude-fable-5-1", self.held)
        self.assertEqual(len({names[identity] for identity in self.held}), len(self.held))

    def test_dates_remain_source_verified_not_build_time(self):
        releases = json.loads((ROOT / "data/frontier/registry.json").read_text())
        self.assertEqual(self.registry["verifiedAt"], releases["verifiedAt"])
        by_id = {model["id"]: model for model in self.registry["models"]}
        for entry in releases["models"]:
            if entry["id"] in self.held:
                self.assertNotIn(entry["id"], by_id)
                continue
            self.assertEqual(by_id[entry["id"]]["releaseDate"], entry["releasedAt"] or "")
            self.assertEqual(by_id[entry["id"]]["verifiedAt"], entry["verifiedAt"])

    def test_release_update_links_use_exact_fixed_registry_sources(self):
        path = ROOT / "data/live/source-registry.json"
        sources = {source["id"]: source for source in json.loads(path.read_text())["sources"]}
        for release in self.registry["models"]:
            source = sources[release["liveSourceId"]]
            self.assertEqual(source["kind"], "release")
            self.assertEqual(source["url"], release["sourceUrl"])
            self.assertIn(release["id"], source["relatedIds"])
        inputs = self.snapshot["manifest"]["integration"]["inputFiles"]
        self.assertIn({"path": "data/live/source-registry.json", "sha256": pulse.digest(path.read_bytes())}, inputs)

    def test_original_style_changes_are_only_factual_counts(self):
        style = lambda html: re.findall(r"<style[^>]*>(.*?)</style>", html, re.DOTALL)
        expected = style(self.html)
        expected = [s.replace("repeat(17,1fr)", "repeat(18,1fr)").replace(
            "Numeric 1,485 / Nonnumeric 327 / Total original cells 1,812",
            "Numeric 1,664 / Nonnumeric 358 / Total original cells 2,022",
        ) for s in expected]
        self.assertEqual(style(self.integrated), expected)
        self.assertIn('<link rel="stylesheet" href="/continuum/integration.css">', self.integrated)
        self.assertIn('<script defer src="/continuum/integration.js"></script>', self.integrated)

    def test_renderer_and_interaction_code_is_preserved_before_owned_hooks(self):
        scripts = lambda html: re.findall(r"<script>(.*?)</script>", html, re.DOTALL)
        original = scripts(self.html)
        self.assertEqual(len(original), 1)
        expected = original[0].replace("Seventeen reports. Many contexts.", "18 reports. Many contexts.")
        expected = expected.replace("Seventeen sources.", "18 sources.")
        self.assertEqual(scripts(self.integrated), [expected])

    def test_embedded_json_cannot_terminate_script_element(self):
        payload = {"label": "</script><script>alert(1)</script>"}
        self.assertNotIn("<", pulse.serialize(payload))
        self.assertEqual(json.loads(pulse.serialize(payload)), payload)

    def invoke(self, output, args):
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = pulse.main(args, output_dir=output)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_check_is_read_only_and_detects_artifact_drift(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            with mock.patch.object(pulse, "build_payload", return_value=(self.files, self.summary)):
                self.assertEqual(self.invoke(output, [])[0], 0)
                target = output / "pulse.html"
                os.utime(target, ns=(1_000_000_000, 1_000_000_000))
                self.assertEqual(self.invoke(output, ["--check"])[0], 0)
                self.assertEqual(target.stat().st_mtime_ns, 1_000_000_000)
                target.write_text("changed")
                code, _, error = self.invoke(output, ["--check"])
                self.assertEqual(code, 1)
                self.assertIn("differs from deterministic reconstruction", error)
                self.assertEqual(target.read_text(), "changed")

    def test_check_missing_artifact_does_not_create_directory(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "missing"
            with mock.patch.object(pulse, "build_payload", return_value=(self.files, self.summary)):
                code, _, error = self.invoke(output, ["--check"])
            self.assertEqual(code, 1)
            self.assertIn("Pulse artifact is missing", error)
            self.assertFalse(output.exists())


class PulseIntegrationSemanticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        files, _ = pulse.build_payload()
        code = r"""
const fs = require('node:fs'), h = fs.readFileSync(0, 'utf8');
const start = h.indexOf('const C=(()=>');
const {C,L,F,X} = new Function(h.slice(start,h.indexOf('const Semantic=(()=>',start))+';return {C,L,F,X};')();
const data = JSON.parse(h.match(/<script type="application\/json" id="snapshot-data">([\s\S]*?)<\/script>/)[1]);
const registry = JSON.parse(h.match(/<script type="application\/json" id="frontier-data">([\s\S]*?)<\/script>/)[1]);
const index = X.makeSceneIndex(C.makeIndex(data)), count = data.sources.length;
const source = data.sources.at(-1), row = index.bySource.get(source.id)[0], i = index.ord.get(row.id);
const point = X.scenePoint(index,row,i,0), f = .5/index.bySource.get(source.id).length;
const angle = (count-1)/count*Math.PI*2+f*1.4, radius=.19+f*.28;
const model=registry.models.find(m=>m.id==='deepseek-v4-1-flash');
const annotated=F.annotateRegistry(index,registry).models.find(m=>m.id===model.id);
const negative=F.annotateRegistry(index,{...registry,models:[{...model,scoreModelIds:[]}]}).models[0];
const fmtPrice=new Function('n',h.match(/function fmtPrice\(n\)\{(.+)\}/)[1]);
console.log(JSON.stringify({
 angleError:Math.abs(point.x-(.5+Math.cos(angle)*radius*1.55)),
 stackRight:Math.max(...index.bySource.get(source.id).map(o=>X.scenePoint(index,o,index.ord.get(o.id),1).x)),
 prices:[1.2,4.5,.006,10].map(fmtPrice),
 actualCells:annotated.observationCount,
 expectedCells:data.observations.filter(o=>model.scoreModelIds.includes(o.modelId)).length,
 negativeCells:negative.observationCount,
 negativeIdentity:negative.snapshotModelId,
 counts:{numeric:index.numeric.length,missing:index.missing.length},
}));
"""
        result = subprocess.run(["node", "-e", code], input=files["pulse.html"], capture_output=True, check=True)
        cls.result = json.loads(result.stdout)

    def test_added_report_geometry_uses_actual_source_count(self):
        self.assertLess(self.result["angleError"], 1e-12)
        self.assertLess(self.result["stackRight"], 1)

    def test_price_formatter_retains_real_fractional_rates(self):
        self.assertEqual(self.result["prices"], ["$1.2/MTok", "$4.5/MTok", "$0.006/MTok", "$10/MTok"])

    def test_registry_matches_only_explicit_ids_and_preserves_missingness(self):
        self.assertEqual(self.result["actualCells"], self.result["expectedCells"])
        self.assertEqual(self.result["negativeCells"], 0)
        self.assertIsNone(self.result["negativeIdentity"])
        self.assertEqual(self.result["counts"], {"numeric": 1664, "missing": 358})


if __name__ == "__main__":
    unittest.main()
