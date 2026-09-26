#!/usr/bin/env python3
"""Reproduce the retained September 12 source-freshness audit without networking.

The audit distinguishes HTTP reachability, exact score-table equality, unchanged
chart bytes, release metadata and historical comparator identities. --check is
read-only. A later refresh must retain new bounded responses and review changes.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipeline_io import read_bounded, write_atomic

SNAPSHOT = ROOT / "data/frontier/raw/2026-09-12"
REGISTRY_SNAPSHOT = SNAPSHOT / "registry-reviewed.json"
OUT = ROOT / "data/frontier/freshness-audit.json"


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


frontier = module("frontier_audit_helpers", "import-frontier-scores.py")
openai = module("openai_audit_helpers", "import-openai-scores.py")


class NoSupTables(frontier.TableParser):
    def __init__(self):
        super().__init__()
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag == "sup":
            self.skip += 1
        if not self.skip:
            super().handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == "sup":
            self.skip -= 1
            return
        if not self.skip:
            super().handle_endtag(tag)

    def handle_data(self, text):
        if not self.skip:
            super().handle_data(text)


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ignore = 0
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.ignore += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.ignore -= 1

    def handle_data(self, text):
        if not self.ignore:
            self.parts.append(text)


def kimi_chart(text):
    objects = []
    for chunk in re.findall(r"self\.__next_f\.push\((\[.*?\])\)</script>", text):
        try:
            value = json.loads(chunk)
        except json.JSONDecodeError:
            continue
        if len(value) < 2 or not isinstance(value[1], str):
            continue
        for match in re.finditer(r'\{"options":', value[1]):
            try:
                obj, _ = json.JSONDecoder().raw_decode(value[1][match.start():])
            except json.JSONDecodeError:
                continue
            if "data" in obj and obj not in objects:
                objects.append(obj)
    if len(objects) != 1 or len(objects[0]["data"]) != 35:
        raise ValueError("Kimi chart extraction shape changed")
    return objects[0]


def build_payload():
    registry = json.loads(REGISTRY_SNAPSHOT.read_text())
    bundles = [json.loads(p.read_text()) for p in sorted((ROOT / "data/scores").glob("*.json"))]
    score_sources = [s for b in bundles for s in b["sources"]]
    models = {m["id"]: m for b in bundles for m in b["models"]}
    observations = [o for b in bundles for o in b["observations"]]
    snapshots = {}
    for p in sorted(SNAPSHOT.glob("*.meta.json")):
        meta = json.loads(p.read_text())
        if "rawPath" not in meta:
            raise ValueError("Unresolved fetch: " + meta["id"])
        content = read_bounded(ROOT / meta["rawPath"], 5 * 1024 * 1024)
        if hashlib.sha256(content).hexdigest() != meta["sha256"]:
            raise ValueError("Snapshot hash mismatch: " + meta["id"])
        snapshots[meta["id"]] = meta
    assets = json.loads((SNAPSHOT / "asset-checks.json").read_text())
    for asset in assets:
        old = ROOT / "data/scores/raw" / asset["id"]
        if hashlib.sha256(old.read_bytes()).hexdigest() != asset["previousSha256"]:
            raise ValueError("Previous visual asset changed: " + asset["id"])
        if asset["status"] != "unchanged" or asset["sha256"] != asset["previousSha256"]:
            raise ValueError("Changed visual asset needs review: " + asset["id"])

    checks = []
    for source in score_sources:
        sid = source["id"]
        snapshot_id = "deepseek-v4-1-flash-card" if sid == "deepseek-v4-1-flash-2026-09-10" else sid
        meta = snapshots[snapshot_id]
        text = (ROOT / meta["rawPath"]).read_text()
        methods = []
        count = 0
        if sid.startswith("openai-"):
            spec = next(s for s in openai.SPECS if s["id"] == sid)
            old_rows = openai.parse_tables((ROOT / "data/scores/raw" / spec["file"]).read_text())
            parser = NoSupTables()
            parser.feed(text)
            current = {}
            for table in parser.tables:
                if len(table[0]) < 2 or not openai.clean(table[0][1]).startswith("GPT-"):
                    continue
                for row in table[1:]:
                    for column, cell in zip(table[0][1:], row[1:]):
                        current[(openai.clean(row[0]), openai.clean(column))] = openai.clean(cell)
            expected = {(r["label"], m): c for r in old_rows for m, c in zip(r["models"], r["cells"])}
            if expected != current:
                raise ValueError("OpenAI comparison cells changed: " + sid)
            count = len(expected)
            methods.append("every table cell and model header match after removing footnote superscripts")
        elif sid == "kimi-k3":
            old = (ROOT / "data/scores/raw/kimi-k3.html").read_text()
            if kimi_chart(old) != kimi_chart(text):
                raise ValueError("Kimi embedded comparison changed")
            count = 210
            methods.append("all 35 embedded comparison rows, six columns and row comments are identical")
        elif sid == "grok-4-6":
            parser = VisibleText()
            parser.feed(text)
            current = " ".join(" ".join(parser.parts).split())
            expected = " ".join((ROOT / "data/scores/raw/grok-4-6.text.txt").read_text().split())
            def eval_grid(value):
                return value[value.index("Evals"):value.index("Best score per evaluation in bold.")]
            if eval_grid(current) != eval_grid(expected):
                raise ValueError("Grok evaluation grid changed")
            count = 40
            methods.append("complete visible evaluation grid, headers and original score strings match")
        elif sid == "deepseek-v4-1-flash-2026-09-10":
            methods.append("new pinned official model card; deterministic importer validates 209 source cells and 210 split observations")
            count = 209
        elif sid == "qwen3-8-max-0902":
            parser = frontier.TableParser()
            parser.feed(text)
            if parser.tables:
                raise ValueError("Qwen product page now has tables; review score coverage")
            methods.append("official product page still has no HTML comparison table; exact snapshot independently registered")
        else:
            old_path = ROOT / "data/scores/raw" / (sid + ".html")
            if old_path.exists():
                old, new = frontier.TableParser(), frontier.TableParser()
                old.feed(old_path.read_text())
                new.feed(text)
                if old.tables != new.tables:
                    raise ValueError("HTML tables changed: " + sid)
                if old.tables:
                    methods.append("all original HTML tables, headers, displayed values and in-table footnotes are identical")
            matching = [a for a in assets if a["id"].startswith(sid) or (sid == "glm-5-3-flash-model-card" and a["id"].startswith("glm-5-3-flash-card"))]
            if matching:
                methods.append(str(len(matching)) + " original chart/methodology assets re-fetched with identical SHA-256")
            if not methods:
                raise ValueError("No numerical evidence validation for " + sid)
        checks.append({"sourceId": sid, "url": source["url"], "httpStatus": meta.get("httpStatus", meta.get("status")), "verifiedAt": meta["retrievedAt"], "retainedScoreSnapshotAt": source["retrievedAt"], "currentSnapshotPath": meta["rawPath"], "currentSha256": meta["sha256"], "scoreEvidenceStatus": "newly-imported" if sid.startswith("deepseek-v4-1") else "verified-unchanged", "methods": methods, "directCellComparisons": count, "observationCount": sum(o["sourceId"] == sid for o in observations)})

    release_by_score_model = {mid: entry for entry in registry["models"] for mid in entry["scoreModelIds"]}
    model_audit = []
    for mid, model in sorted(models.items()):
        entry = release_by_score_model.get(mid)
        source_ids = sorted({o["sourceId"] for o in observations if o["modelId"] == mid})
        if not source_ids and not entry:
            raise ValueError("Model has neither source observations nor verified registry entry: " + mid)
        item = {"modelId": mid, "name": model["name"], "provider": model["provider"], "role": "current-registry" if entry else "base-checkpoint" if mid.endswith("-base") else "historical-comparator", "sourceIds": source_ids, "registryId": entry["id"] if entry else None, "releaseMetadataVerified": bool(entry), "notes": "Historical reported checkpoint identity; current API availability is not inferred from old scores." if not entry else entry["notes"]}
        if mid in ("deepseek-v4-flash", "deepseek-v4-flash-0731", "deepseek-v4-flash-vision-exp"):
            item.update(apiLifecycle="retired-alias-routes-to-v4-1-flash", lifecycleSourceUrl="https://www.deepseek.com/en/news/deepseek-v4-1-flash/", notes="Historical benchmark scores retain their original checkpoint identities. Current legacy V4 Flash and Vision Exp API aliases route to V4.1 Flash; do not relabel these observations.")
        elif mid in ("deepseek-v4-pro", "deepseek-v4-pro-0813"):
            item.update(apiLifecycle="continued-service-in-current-pricing-docs", lifecycleSourceUrl="https://api-docs.deepseek.com/quick_start/pricing/", earlierAnnouncementUrl="https://www.deepseek.com/en/news/deepseek-v4-1-flash/", notes="The September 10 announcement scheduled a September 14 reroute, but the currently retrieved pricing documentation explicitly continues V4 Pro service after September 14 with unchanged billing until further notice. Preserve this official-document discrepancy and all historical checkpoint identities.")
        model_audit.append(item)
    return {"schemaVersion": 1, "verifiedAt": max(m["retrievedAt"] for m in snapshots.values()), "scope": "Every source report and model/configuration identity in the local score ledger was checked against retained official evidence on September 12, 2026. Table equality and asset hashes validate the ingested numerical evidence; they do not establish that all prose, all linked appendices, every provider release, or all model weights were audited.", "sourceCount": len(checks), "modelCount": len(model_audit), "providerCount": len({m["provider"] for m in model_audit}), "observationCount": len(observations), "sources": checks, "models": model_audit, "visualAssetChecks": assets, "releaseRegistry": {"path": str(REGISTRY_SNAPSHOT.relative_to(ROOT)), "sha256": hashlib.sha256(REGISTRY_SNAPSHOT.read_bytes()).hexdigest(), "entries": len(registry["models"])}, "limitations": ["Model weights are not downloaded or served by this project; retained files are report evidence and metadata.", "Current registry coverage is a reviewed selection within represented providers, not an exhaustive worldwide model inventory.", "MiMo V2.5 Pro, Qwen3.8-Flash and Nemotron 3.5 Lightning have current official metadata but no imported score observations.", "GLM release days and MiMo V2.5 Pro / Qwen3.8-Flash release days remain unknown; conflicting Mistral dates are not resolved by guessing.", "Original report publication dates remain separate from independently verified model release dates and verification timestamps."]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    try:
        payload = build_payload()
        content = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode()
        if args.check:
            if not OUT.exists() or OUT.read_bytes() != content:
                raise ValueError("Freshness audit differs from deterministic reconstruction")
        else:
            write_atomic(OUT, content)
    except (ValueError, OSError, KeyError, AssertionError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps({"mode": "checked" if args.check else "rebuilt", "sources": payload["sourceCount"], "models": payload["modelCount"], "observations": payload["observationCount"], "assets": len(payload["visualAssetChecks"])}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
