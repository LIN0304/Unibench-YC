#!/usr/bin/env python3
"""Rebuild the September 10 DeepSeek release from its retained official model card.

No network or model execution. Source cells, HLE subsets, base checkpoints and
eight agent harness configurations remain separately attributable.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipeline_io import read_bounded, write_atomic

SNAPSHOT = ROOT / "data/frontier/raw/2026-09-12"
OUT = ROOT / "data/scores/deepseek-v4-1.json"
SID = "deepseek-v4-1-flash-2026-09-10"
RELEASED = "2026-09-10"
MODEL = "deepseek-v4-1-flash"
CARD_SHA256 = "e10cd593e102280c6d796619622510a53d3a8cb34de3059371870cc913561f1e"
SCAFFOLDS = ["Claude Code", "Codex", "OpenCode", "Pi", "mini-SWE", "DSH Minimal", "DSH Standard", "DSH PTC"]

spec = importlib.util.spec_from_file_location("frontier_helpers", ROOT / "scripts/import-frontier-scores.py")
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)


def build_payload():
    card = SNAPSHOT / "deepseek-v4-1-flash-card.html"
    raw = read_bounded(card, 5 * 1024 * 1024)
    meta = json.loads(card.with_suffix(".meta.json").read_text())
    if hashlib.sha256(raw).hexdigest() != CARD_SHA256 or meta["sha256"] != CARD_SHA256:
        raise ValueError("Official model card changed; review its tables and pinned hash")
    parser = helpers.TableParser()
    parser.feed(raw.decode())
    base, instruct, scaffolds, *_ = parser.tables
    if instruct[0][1:] != ["Opus-5.0", "GPT-5.6 Sol", "K3", "GLM-5.3", "DS-V4-Pro", "DS-V4-Flash", "DS-V4.1-Flash"]:
        raise ValueError("Frontier comparison header changed")
    if scaffolds[0][1:] != SCAFFOLDS:
        raise ValueError("Agent scaffold header changed")
    aliases = {"Opus-5.0": "Claude Opus 5", "K3": "Kimi K3", "DS-V4-Pro": "DeepSeek V4 Pro", "DS-V4-Flash": "DeepSeek V4 Flash", "DS-V4.1-Flash": "DeepSeek V4.1 Flash"}
    models, benchmarks, observations = {}, {}, []

    def add(label, column, value, table, row_number, col_number, conditions, *, harness=None, subset=None, original=None):
        name = aliases.get(column, column.replace("DeepSeek-V4.1-", "DeepSeek V4.1 ").replace("DeepSeek-V4-", "DeepSeek V4 ").replace("-Base", " Base"))
        mid = MODEL + "-harness-" + helpers.slug(harness) if harness else helpers.slug(name)
        if harness:
            name = "DeepSeek V4.1 Flash · " + harness
        models.setdefault(mid, {"id": mid, "name": name, "provider": helpers.provider(name), "releasedAt": RELEASED if mid.startswith(MODEL) else None})
        variant = table + ("-" + subset if subset else "")
        bid = helpers.slug(label + " " + variant + " " + SID)
        # The card prints metric names but no percent symbol. Preserve score units
        # instead of assuming that every Pass@1 / EM number is a percentage.
        unit = "rating" if "(Rating)" in label else "score"
        benchmarks.setdefault(bid, {"id": bid, "name": label + " · " + table + (" · " + subset if subset else ""), "unit": unit, "direction": "higher", "domain": helpers.domain(label), "catalogIds": helpers.catalog_ids(re.sub(r"\s*\([^)]*\)$", "", label)), "protocol": SID + " / " + variant})
        display = value.strip()
        if display in ("—", "–", "-"):
            numeric = None
        elif re.fullmatch(r"\d+(?:\.\d+)?†?", display):
            numeric = float(display.rstrip("†"))
        else:
            raise ValueError("Unreviewed numeric syntax: " + display)
        observations.append({"id": helpers.slug(SID + " " + bid + " " + mid), "modelId": mid, "benchmarkId": bid, "sourceId": SID, "date": RELEASED, "value": numeric, "displayValue": display, "conditions": "Source column: " + column + ". " + conditions, "reportedModelLabel": column, "reportedBenchmarkLabel": label, "reportedCell": original if original is not None else value, "sourceTable": table, "sourceRow": row_number, "sourceColumn": col_number})

    main_rows = 0
    for rn, values in enumerate(instruct[1:], 1):
        if not any(values[1:]):
            continue
        main_rows += 1
        label = values[0]
        for cn, (column, cell) in enumerate(zip(instruct[0][1:], values[1:]), 1):
            condition = "Instruct comparison; maximum reasoning effort. DeepSeek V4.1 Flash uses reasoning_effort=100, temperature=1.0, top_p=0.95. Comparator sampling and exact checkpoints are not fully specified; published columns are not automatically equivalent to other reports. "
            if column == "DS-V4.1-Flash":
                if "DeepSWE" in label:
                    condition += "Harness=mini-SWE; context=1M tokens. "
                elif any(x in label for x in ["Terminal-Bench", "NL2Repo", "ProgramBench"]):
                    condition += "Harness=DeepSeek Harness Minimal; context=1M tokens. "
                elif "SEC-Bench" in label:
                    condition += "Harness=Claude Code. "
                elif any(x in label for x in ["Chartography", "BabyVision", "ZeroBench"]):
                    condition += "Harness=Claude Code; context=512k tokens. "
                elif any(x in label for x in ["AutomationBench", "Agent's Last Exam"]):
                    condition += "Harness=official scaffold. "
                else:
                    condition += "Harness not specified for this row. "
            if label == "HLE (Pass@1)":
                if "(" in cell:
                    match = re.fullmatch(r"(\d+\.\d+) \((\d+\.\d+)†\)", cell)
                    if not match:
                        raise ValueError("HLE paired cell format changed")
                    add(label, column, match[1], "instruct", rn, cn, condition + "HLE full set; paired source cell retained.", subset="full-set", original=cell)
                    add(label, column, match[2] + "†", "instruct", rn, cn, condition + "HLE text-only subset; dagger marks subset; paired source cell retained.", subset="text-only", original=cell)
                else:
                    subset = "text-only" if "†" in cell else "full-set"
                    add(label, column, cell, "instruct", rn, cn, condition + ("HLE text-only subset; dagger marks subset." if subset == "text-only" else "HLE full set; no text-only dagger in source."), subset=subset)
            else:
                add(label, column, cell, "instruct", rn, cn, condition)
    if main_rows != 19:
        raise ValueError("Expected 19 instruct rows")

    for rn, values in enumerate(scaffolds[1:], 1):
        for cn, (harness, cell) in enumerate(zip(SCAFFOLDS, values[1:]), 1):
            conditions = f"Harness={harness}; reasoning_effort=100; temperature=1.0; top_p=0.95; context=1M tokens; max_steps=500; Linux containers. "
            conditions += "N=8 samples per task; metric=Resolved." if "DeepSWE" in values[0] else "N=3 samples per task; metric=Pass@1; no network access."
            add(values[0], harness, cell, "scaffolds", rn, cn, conditions, harness=harness)

    base_rows = 0
    for rn, values in enumerate(base[1:], 1):
        if not any(values[2:]) or values[0] == "Architecture" or values[0].startswith("#"):
            continue
        base_rows += 1
        for cn, (column, cell) in enumerate(zip(base[0][2:], values[2:]), 2):
            add(values[0], column, cell, "base", rn, cn, f"Base checkpoint; shots={values[1]}; provider internal framework, shared base-model evaluation settings. Scores within 0.3 are treated as equivalent by the source. Do not compare as instruct-model results.")
    if base_rows != 20 or len(observations) != 210:
        raise ValueError("Expected 60 base cells plus 150 instruct observations")
    if len({o["id"] for o in observations}) != len(observations):
        raise ValueError("Observation identity collision")
    source = {"id": SID, "name": "DeepSeek V4.1 Flash official model card", "url": meta["url"], "publishedAt": RELEASED, "retrievedAt": meta["retrievedAt"], "kind": "official-model-card", "status": "retrieved", "rawPath": str(card.relative_to(ROOT)), "sha256": CARD_SHA256, "releaseSourceUrl": "https://www.deepseek.com/en/news/deepseek-v4-1-flash/", "notes": "Complete 19-row instruct comparison and 2-row eight-scaffold comparison: 149 original instruct cells become 150 observations because HLE full/text-only paired values are split. Also includes all 20 base-evaluation rows, 60 cells. Parameters and recommended sampling specifications excluded from scores. Original labels, row/column coordinates, missing values and paired source cells retained. Provider claims, not independent reruns. Model weights are remote; this project retains report evidence only.", "observationCount": len(observations), "numericObservationCount": sum(o["value"] is not None for o in observations)}
    return {"sources": [source], "models": sorted(models.values(), key=lambda m: m["id"]), "benchmarks": sorted(benchmarks.values(), key=lambda b: b["id"]), "observations": observations}


def main(argv=None, *, output_path=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    target = output_path or OUT
    try:
        payload = build_payload()
        content = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode()
        if args.check:
            if not target.exists() or target.read_bytes() != content:
                raise ValueError("Score artifact differs from deterministic reconstruction")
        else:
            write_atomic(target, content)
    except (ValueError, OSError, AssertionError, KeyError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps({"mode": "checked" if args.check else "rebuilt", "observations": len(payload["observations"]), "sourceCells": 209, "numeric": sum(o["value"] is not None for o in payload["observations"])}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
