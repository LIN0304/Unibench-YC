#!/usr/bin/env python3
"""Rebuild OpenAI comparison-table observations from preserved primary web text."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import unicodedata
from collections import Counter
from datetime import date
from pathlib import Path

from pipeline_io import read_bounded, write_atomic

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data/scores/raw"
OUTPUT = ROOT / "data/scores/openai.json"
RETRIEVED_AT = "2026-09-07T04:33:35Z"
MAX_BYTES = 200_000
SPECS = [
    {
        "id": "openai-gpt-6-astra-2026-09-03",
        "name": "OpenAI GPT-6 Astra release comparison",
        "url": "https://openai.com/index/gpt-6-astra/",
        "publishedAt": "2026-09-03",
        "file": "openai-gpt-6-astra.web.txt",
        "rows": 40,
        "cells": 240,
        "columns": 6,
        "notes": "Publisher-reported comparison, not an independent reproduction. All 40 table rows and six column labels are retained. Scores use the best observed effort; research/API behavior can differ from ChatGPT. Publication date corroborated by OpenAI's dated launch safety overview and the related-article link on the GPT-5.6 report. Some Fable-labelled cells explicitly measure Mythos configurations with fewer safeguards; these observations use separate configuration identities.",
    },
    {
        "id": "openai-gpt-5-6-2026-07-09",
        "name": "OpenAI GPT-5.6 launch comparison",
        "url": "https://openai.com/index/gpt-5-6/",
        "publishedAt": "2026-07-09",
        "file": "openai-gpt-5-6.web.txt",
        "rows": 39,
        "cells": 302,
        "columns": 11,
        "notes": "Publisher-reported comparison, not an independent reproduction. All 39 rows are retained; model headers vary between sections and contain 11 distinct model/configuration labels. The report contains later pricing updates, but observations use its original July 9 publication date rather than an invented evaluation-run date. Ultra is a four-agent configuration. Launch-table values are retained where narrative text reports a different setting or value.",
    },
]

ASTRA_CATALOG = [
    "B0139", "B0146", "B0148", "B0138", "B0391", "B0444", "B0151", "B0493",
    "B0494", "B0454", "B0125", "B0128", "B0129", "B0129", "B0495", "B0096",
    "B0127", "B0455", "B0048", "B0010", "B0152", "B0496", "B0153", "B0154",
    "B0155", "B0156", "B0497", "B0157", "B0158", "B0498", "B0499", "B0500",
    "B0501", "B0502", "B0503", "B0150", "B0150", "B0149", "B0443", "B0442",
]
RELATED = {
    "GDPval-AA v2": ["B0070"],
    "Terminal-Bench 2.1": ["B0451"],
    "Artificial Analysis Intelligence Index v4.1": ["B0453"],
    "gdp.pdf": ["B0075"],
    "RSI Index": ["B0028"],
    "FrontierMath Tier 1-3 (v2)": ["B0217"],
}
DOMAINS = {
    "computer use": "agents", "professional": "professional", "coding": "coding",
    "academic": "knowledge", "science and health": "science", "cybersecurity": "safety",
    "alignment": "safety", "long context": "retrieval", "abstract reasoning": "reasoning",
    "self-improvement": "coding", "multimodal": "multimodal", "tool use": "agents",
}


def clean(value: str) -> str:
    value = re.sub(r"cite.*?", "", value)
    value = re.sub(r"[⁰¹²³⁴⁵⁶⁷⁸⁹]", "", value)
    value = re.sub(r"[\^{}]", "", value)
    value = unicodedata.normalize("NFKC", value)
    value = value.translate(str.maketrans({"‐": "-", "‑": "-", "–": "-", "’": "'"}))
    return " ".join(value.split())


def slug(value: str) -> str:
    text = unicodedata.normalize("NFKD", clean(value)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def parse_tables(text: str) -> list[dict]:
    rows, columns, section = [], [], ""
    for raw in text.splitlines():
        match = re.match(r"^L(\d+):\s*(.*)", raw)
        if not match:
            continue
        line_number, line = int(match[1]), match[2]
        if line.startswith("### "):
            section = clean(line[4:])
            columns = []
        if "  | " not in line:
            continue
        raw_cells = line.split("  | ")
        cells = [clean(cell) for cell in raw_cells]
        if len(cells) > 1 and cells[1].startswith("GPT-"):
            columns = cells[1:]
            if len(set(columns)) != len(columns):
                raise ValueError("Duplicate model column")
            continue
        if not columns or len(cells) != len(columns) + 1:
            raise ValueError(f"Missing or inconsistent model header at source line {line_number}")
        if section.lower() not in DOMAINS:
            raise ValueError(f"Unmapped source section: {section}")
        rows.append({"label": cells[0], "section": section, "line": line_number,
                     "models": list(columns), "cells": cells[1:], "rawCells": raw_cells[1:]})
    if len({row["label"] for row in rows}) != len(rows):
        raise ValueError("Duplicate benchmark row")
    return rows


def parse_value(cell: str) -> tuple[float | None, str | None]:
    if cell in {"-", "—", "", "N/A"}:
        return None, None
    match = re.fullmatch(r"([0-9][0-9,]*(?:\.[0-9]+)?)\s*(%|Elo|Index score)?", cell)
    if not match:
        raise ValueError(f"Unparsed score cell: {cell!r}")
    return float(match[1].replace(",", "")), match[2] or "score"


def benchmark_name(label: str, astra: bool) -> str:
    # A row called BenchCAD uses tools in Astra, but the July report has separate
    # plain and Python-tool rows. Keep these protocols distinct.
    if astra and label == "BenchCAD":
        return "BenchCAD (with tools; Astra report protocol)"
    if astra and label == "GeneBench Pro":
        return "GeneBench Pro v13"
    if astra and label == "LifeSciBench":
        return "LifeSciBench Gold v1"
    return label


def domain_for(label: str, section: str) -> str:
    if "FrontierMath" in label:
        return "mathematics"
    if label in {"GPQA Diamond", "Terminal-Bench Science 0.1"}:
        return "science"
    if label.startswith(("BenchCAD", "OpenScore", "Internal Design")):
        return "creative"
    if label == "BrowseComp":
        return "retrieval"
    if "Intelligence Index" in label:
        return "reasoning"
    return DOMAINS[section.lower()]


def cell_conditions(label: str, column: str, astra: bool, missing: bool) -> str:
    notes = [
        "Publisher-reported table cell; not independently reproduced.",
        "Report date is the publication date, not a verified evaluation-run date.",
    ]
    if astra:
        notes.append("Best observed score across effort settings; research/API prompts and tools may differ from production ChatGPT.")
        if column == "GPT-5.6 Sol":
            notes.append("Sol is the API/Codex/Work version, distinct from the August Chat-only update (footnote 2).")
        if label.startswith("OSWorld"):
            notes.append("OSWorld 2.0 v2026.08.08 offline subset; partial credit. Claude uses official leaderboard settings, without Fable 5.1 system-card task/grading modifications (footnote 3).")
        if label == "BenchCAD":
            notes.append("With tools; geometric-overlap score. Claude results use three evaluation modifications described in its system card (footnote 5).")
        if "FrontierCode" in label and column == "GPT-6 Astra":
            notes.append("Codex-like developer instructions encourage repository inspection, existing utilities and relevant tests; prompt was not optimized for this evaluation (footnote 8).")
        if label.startswith("HealthBench"):
            notes.append("Length-adjusted, unclipped scoring. Claude models independently evaluated with GPT-5.4 grading; Fable 5.1 uses Opus 5 fallback for provider refusals (footnote 11).")
        if label in {"GeneBench Pro", "LifeSciBench", "MedChemBench (Internal)"}:
            notes.append("Footnote 12 names GeneBench Pro v13 and LifeSciBench Gold v1. Fable 5/5.1 omitted because they refuse most questions; blank cells are not zero performance.")
        if label == "ExploitGym":
            notes.append("Astra and Sol tested without the six-hour time limit (footnote 13); cyber testing uses reduced production safeguards.")
        if label == "ExploitBench (June-Aug 2026)":
            notes.append("Internal set of 20 high-severity V8 vulnerabilities across 13 stable Chrome releases; some may not allow arbitrary code execution under evaluation constraints (footnote 14).")
            if column == "GPT-5.6 Sol":
                notes.append("Reported 5.5% is affected by a 300-turn limit; the footnote separately gives 11.5% with fewer limit hits. The table value is preserved.")
        if label == "SRE-Bench":
            notes.append("Single-attempt success; narrative four-attempt results are a separate protocol and are not substituted into this row.")
        if label.startswith("Internal computer use safety"):
            notes.append("Generic research computer-use harness; provider safeguards/tool implementations differ. The row without AutoReview omits normal production confirmation protections (footnote 16).")
        if label in {"ScreenSpot-Pro (no tools)", "ExploitGym"} and column.startswith("Claude Fable") and not missing:
            notes.append(f"Column label {column}; footnote 17 states the score is from Mythos, its configuration with fewer safeguards. Model identity is separated from guarded Fable.")
        if label == "ARC-AGI-3" and column == "GPT-6 Astra":
            notes.append("OpenAI Responses API harness changes two general settings for real-world behavior; not ARC-specific changes (footnote 1).")
    else:
        notes.append("July launch table; effort is not uniformly specified for every cell. Preserve model/configuration labels and source conditions.")
        if column == "GPT-5.6 Sol Ultra":
            notes.append("Ultra is a four-agent configuration. Latency is measured for the root agent; cost/token totals include all agents (footnote 6).")
        if label == "Agents' Last Exam" and column == "GPT-5.6 Sol":
            notes.append("Table reports 52.7%; narrative separately reports 53.6 at another setting. The table value is retained.")
        if label == "BenchCAD":
            notes.append("Plain BenchCAD row; the source separately lists a Python-tool row. Do not merge those protocols.")
        if label == "BenchCAD (python tool)":
            notes.append("Python-tool protocol, distinct from the plain BenchCAD row.")
        if label in {"Capture-the-Flag Challenges", "SEC-Bench Pro", "ExploitBench", "ExploitGym"}:
            notes.append("Cyber capabilities evaluated with reduced safeguards (footnote 1).")
        if label == "ExploitBench":
            notes.append("ExploitBench API harness, five seeds and reasoning continuity (footnote 2).")
        if label == "ExploitGym":
            notes.append("Sol's 33.7% is the six-hour setting; narrative separately reports 24.9% under two hours. Alpha-API runs rescaled to public-API speed may exceed reported time limits after rescaling (footnote 3).")
        if label.startswith("HealthBench"):
            notes.append("Official HealthBench Professional paper scoring; not comparable to Anthropic system-card results. Extracted superscript numbering differs from the matching footnote statement.")
        if label == "ARC-AGI-3" and column == "Claude Opus 4.8":
            notes.append("High effort, not max, because it is the only published Opus 4.8 result (footnote 8).")
        if label == "GeneBench Pro" and column == "Claude Fable 5":
            notes.append("Fable 5 omitted because most advanced biology questions are refused, according to the source explanation.")
    if "lower is better" in label:
        notes.append("Lower values are better; this is an error/misalignment rate.")
    if missing:
        notes.append("Explicit missing table cell; no numeric score reported for this column and row.")
    return " ".join(notes)


def build() -> dict:
    catalog = json.loads((ROOT / "data/raw/atlas.json").read_text())
    catalog_ids = {b["id"] for b in catalog["benchmarks"]}
    exact_catalog: dict[str, list[str]] = {}
    for benchmark in catalog["benchmarks"]:
        exact_catalog.setdefault(clean(benchmark["name"]).casefold(), []).append(benchmark["id"])
    sources, models, benchmarks, observations = [], {}, {}, []
    for spec in SPECS:
        raw = read_bounded(RAW / spec["file"], MAX_BYTES)
        rows = parse_tables(raw.decode())
        columns = {name for row in rows for name in row["models"]}
        if (len(rows), sum(len(r["cells"]) for r in rows), len(columns)) != (spec["rows"], spec["cells"], spec["columns"]):
            raise ValueError(f"Unexpected table dimensions for {spec['id']}")
        astra = "astra" in spec["id"]
        sources.append({
            **{k: spec[k] for k in ["id", "name", "url", "publishedAt", "notes"]},
            "retrievedAt": RETRIEVED_AT, "kind": "provider release comparison table",
            "rawPath": f"data/scores/raw/{spec['file']}",
            "sha256": hashlib.sha256(raw).hexdigest(),
        })
        for column in columns:
            mid = slug(column)
            released = "2026-09-03" if column == "GPT-6 Astra" else (
                "2026-07-09" if column in {"GPT-5.6 Sol", "GPT-5.6 Terra", "GPT-5.6 Luna", "GPT-5.6 Sol Ultra"} else None)
            models[mid] = {"id": mid, "name": column, "provider": "OpenAI" if column.startswith("GPT") else "Anthropic" if column.startswith("Claude") else "Google", "releasedAt": released}
        for index, row in enumerate(rows):
            label = row["label"]
            name = benchmark_name(label, astra)
            bid = slug(name)
            values = [parse_value(c) for c in row["cells"]]
            units = {unit for _, unit in values if unit}
            if len(units) != 1:
                raise ValueError(f"Ambiguous units for {label}: {units}")
            unit = units.pop()
            if label == "OpenScore String Quartets (1 - OMR-NED)":
                unit = "1 - OMR-NED"
            links = [ASTRA_CATALOG[index]] if astra else RELATED.get(label, exact_catalog.get(label.casefold(), []))
            if not set(links).issubset(catalog_ids):
                raise ValueError("Unknown catalog ID")
            benchmark = {"id": bid, "name": name, "unit": unit, "direction": "lower" if "lower is better" in label else "higher", "domain": domain_for(label, row["section"]), "catalogIds": links}
            if bid in benchmarks:
                previous = benchmarks[bid]
                if (previous["unit"], previous["direction"]) != (unit, benchmark["direction"]):
                    raise ValueError(f"Conflicting benchmark identity for {bid}")
                benchmark["catalogIds"] = sorted(set(previous["catalogIds"] + links))
            benchmarks[bid] = benchmark
            for column, display, (value, _) in zip(row["models"], row["cells"], values):
                model_id = slug(column)
                if astra and value is not None and column.startswith("Claude Fable") and label in {"ScreenSpot-Pro (no tools)", "ExploitGym"}:
                    variant = f"Claude Mythos ({column.removeprefix('Claude ')}, fewer safeguards)"
                    model_id = slug(variant)
                    models[model_id] = {"id": model_id, "name": variant, "provider": "Anthropic", "releasedAt": None}
                observations.append({
                    "id": f"{spec['id']}--{bid}--{model_id}", "modelId": model_id,
                    "benchmarkId": bid, "sourceId": spec["id"], "date": spec["publishedAt"],
                    "value": value, "displayValue": display,
                    "conditions": cell_conditions(label, column, astra, value is None),
                    "reportedModelLabel": column, "reportedBenchmarkLabel": label,
                    "sourceLine": row["line"],
                })
    result = {"sources": sources, "models": sorted(models.values(), key=lambda m: m["name"]),
              "benchmarks": sorted(benchmarks.values(), key=lambda b: b["name"]), "observations": observations}
    validate(result)
    return result


def validate(data: dict) -> None:
    for table in data.values():
        if len({r["id"] for r in table}) != len(table):
            raise ValueError("Duplicate output identity")
    lookup = {key: {r["id"]: r for r in data[key]} for key in ["sources", "models", "benchmarks"]}
    for source in data["sources"]:
        if date.fromisoformat(source["publishedAt"]).isoformat() != source["publishedAt"]:
            raise ValueError("Invalid source publication date")
    for row in data["observations"]:
        if row["modelId"] not in lookup["models"] or row["benchmarkId"] not in lookup["benchmarks"] or row["sourceId"] not in lookup["sources"]:
            raise ValueError("Unresolved observation relationship")
        if row["date"] != lookup["sources"][row["sourceId"]]["publishedAt"]:
            raise ValueError("Observation date must be source publication date")
        if row["value"] is not None and (type(row["value"]) not in (float, int) or not math.isfinite(row["value"])):
            raise ValueError("Observation value must be a finite number or null")
        if row["value"] is not None and lookup["benchmarks"][row["benchmarkId"]]["unit"] == "%" and not 0 <= row["value"] <= 100:
            raise ValueError("Percentage outside declared scale")
    if len(data["observations"]) != 542 or len(data["models"]) != 17:
        raise ValueError("Incomplete table/model coverage")


def main(argv=None, *, output_path=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--check", action="store_true", help="Verify committed JSON equals deterministic reconstruction")
    args = parser.parse_args(argv)
    target = Path(output_path) if output_path is not None else OUTPUT
    try:
        result = build()
        validate(result)
        encoded = (json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
        if args.check:
            if not target.is_file():
                raise ValueError(f"Score artifact is missing: {target}")
            if target.read_bytes() != encoded:
                raise ValueError("Committed OpenAI score data does not match source snapshots")
        else:
            write_atomic(target, encoded)
    except (OSError, ValueError) as error:
        print(f"OpenAI score import failed: {error}", file=sys.stderr)
        return 1
    counts = {key: len(value) for key, value in result.items()}
    counts["numeric"] = sum(o["value"] is not None for o in result["observations"])
    counts["missing"] = sum(o["value"] is None for o in result["observations"])
    counts["bySource"] = dict(Counter(o["sourceId"] for o in result["observations"]))
    print(json.dumps(counts))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
