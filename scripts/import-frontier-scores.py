#!/usr/bin/env python3
"""Rebuild source-attributed observations from retained official report evidence.

No network is required for rebuilding. HTML tables are parsed deterministically;
image tables have explicit, source-linked visual transcriptions below. Protocols
from different reports stay distinct. See docs/FRONTIER_SCORE_SOURCES.md.
"""

from __future__ import annotations
import argparse
import hashlib
import json
import math
import re
import sys
import unicodedata
from collections import Counter
from datetime import date as calendar_date
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipeline_io import read_bounded, write_atomic
RAW = ROOT / "data/scores/raw"
OUT = ROOT / "data/scores/frontier.json"


def slug(s):
    return re.sub(
        r"[^a-z0-9]+",
        "-",
        unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower(),
    ).strip("-")


class TableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self.table = None
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.table = []
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []

    def handle_data(self, text):
        if self.cell is not None:
            self.cell.append(text)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.row.append(" ".join(" ".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            self.tables.append(self.table)
            self.table = None


def tables(source):
    parser = TableParser()
    parser.feed(read_bounded(RAW / (source + ".html"), 5 * 1024 * 1024).decode())
    return parser.tables


def plain(source):
    return (RAW / (source + ".text.txt")).read_text()


def validate_evidence():
    pins = json.loads((RAW / "visual-transcription-hashes.json").read_text())
    for filename, expected in pins.items():
        actual = hashlib.sha256((RAW / filename).read_bytes()).hexdigest()
        assert actual == expected, (
            "Chart changed; transcription needs review: " + filename
        )
    for sid in DATES:
        meta = json.loads((RAW / (sid + ".meta.json")).read_text())
        assert (
            hashlib.sha256((RAW / (sid + ".html")).read_bytes()).hexdigest()
            == meta["sha256"]
        ), sid + " HTML hash mismatch"


# A null date means publication day could not be established from stable evidence.
DATES = {
    "claude-fable-5-1-mythos-5-1": None,
    "muse-spark-1-3": "2026-09-02",
    "gemini-3-8-flash-flash-cyber": "2026-09-02",
    "kimi-k3": None,
    "grok-4-6": "2026-08-12",
    "minimax-m3": "2026-06-01",
    "inkling-small": "2026-07-30",
    "qwen3-8-max-0902": None,
    "deepseek-v4-pro-0813": "2026-08-13",
    "deepseek-v4-flash-vision-exp": "2026-08-21",
    "glm-5-3": None,
    "glm-5-3-flash": None,
    "nvidia-nemotron-3-ultra": "2026-06-04",
    "mistral-medium-3-5-glm-5-2-search-toolkit-report": "2026-08-20",
}
SOURCE_NOTES = {
    "claude-fable-5-1-mythos-5-1": "Official report main comparison table, including Mythos supplementary cell. Page states September 2026 but stable publication day not established. Production safeguards can route cyber tasks to Opus 4.8 and bio tasks to Opus 5; retain fallback conditions. Graph curves and linked system-card appendices are not fully imported.",
    "muse-spark-1-3": "Complete benchmark scorecard visually transcribed from retained official image. Publication date verified in page metadata and visible heading. OSWorld partial and binary are separate metrics. Methodology retained separately.",
    "gemini-3-8-flash-flash-cyber": "Complete primary benchmark image table transcribed, excluding pricing rows (commercial specs, not benchmark results). LVBench static and agentic are separate; comparison cells do not explicitly identify protocol and are kept as unspecified. Additional cyber charts retained; see extraction coverage. Publication date verified in metadata.",
    "kimi-k3": "Complete 35-row, six-model benchmark table parsed from embedded Next.js JSON. Footnote says FrontierSWE dominance current as of July 16, 2026; that evaluation date does not independently establish publication day. Score units absent from most table rows remain score, not assumed percent. Fable 5 uses fallback. GLM nulls retained.",
    "grok-4-6": "Complete ten-row four-model Evals grid parsed from visible DOM text. Date August 12, 2026 verified in heading and metadata. Third-party columns are best of self-reported/public scores; not a common rerun. Grok columns high effort; GPT-5.6 Sol/Fable 5 max.",
    "minimax-m3": "Complete ten-panel primary benchmark chart visually transcribed. Chart asset revised June 19, later than displayed report publication June 1. Thus date is source publication, not measurement date. Metadata UTC date May 31 corresponds to displayed June 1. Additional narrative-only scores and technical appendices are not exhaustive.",
    "inkling-small": "All four HTML benchmark tables imported, excluding parameter-count specifications. Repeated identical table cells deduplicated; additional model columns retained. Page first published July 30; metadata modified August 31, so scores in this current snapshot are not asserted to have existed July 30. Tests ran effort0.99/temp1.0; coding trajectory cap256K; external self-reports retained.",
    "qwen3-8-max-0902": "Official product page retrieved successfully. It describes snapshot alias qwen3.8-max-2026-09-02, pricing and capabilities but publishes no benchmark comparison table. No performance scores invented. Qwen3.8-Max columns elsewhere are not equated to this dated snapshot.",
    "deepseek-v4-pro-0813": "Complete official benchmark image table visually transcribed. HLE without/with tools split. DeepSeek public code-agent evaluations use DeepSeek Harness Minimal Mode, max effort, top_p0.95, temperature1.0. Date verified by official navigation/article breadcrumb.",
    "deepseek-v4-flash-vision-exp": "Complete official benchmark image table visually transcribed. Text-only DeepSeek Flash ignores multimodal input on two starred rows. Date verified by official navigation/article breadcrumb. Code-agent rows use DeepSeek Harness Minimal Mode, max tokens, top_p0.95, temperature1.0.",
    "glm-5-3": "Complete official Hugging Face model-card comparison table imported. ExploitGym two-hour and six-hour budgets split. Stable source publication day unavailable; card update time is not model release date. Most numeric columns do not display units and remain score. Detailed source footnotes retained.",
    "glm-5-3-flash": "Both original AutoClaw HTML tables imported. Page publication metadata and visible date appear generated at request time, so source publication date is unknown. Do not use the earlier unrelated GLM-5 paper date. Extra official model card retained separately; see supplemental coverage.",
    "nvidia-nemotron-3-ultra": "Complete seven-row four-model table imported. Parameter sizes preserved in conditions, model names normalized without treating size as a separate checkpoint. RULER unsupported-context cells remain null. Source publication June4 verified; modified June25.",
    "mistral-medium-3-5-glm-5-2-search-toolkit-report": "All four official SVG benchmark charts imported. FinanceBench150questions/368filings and OfficeQA Pro133questions/696TreasuryBulletins; three retrieval configurations kept separate. Accuracy percent verified in surrounding text. Efficiency ratios in prose are not converted into absolute benchmark scores.",
}

models = {}
benchmarks = {}
observations = {}
sources = {}
atlas = json.loads((ROOT / "data/raw/atlas.json").read_text())
for sid, date in DATES.items():
    meta = json.loads((RAW / (sid + ".meta.json")).read_text())
    sources[sid] = {
        "id": sid,
        "name": meta["name"],
        "url": meta["url"],
        "publishedAt": date,
        "retrievedAt": meta["retrievedAt"],
        "kind": "official-model-report",
        "notes": SOURCE_NOTES[sid],
        "status": "retrieved-no-scores" if sid == "qwen3-8-max-0902" else "retrieved",
        "rawPath": "data/scores/raw/" + sid + ".html",
        "sha256": meta["sha256"],
        "originalAtlasReport": True,
    }

ALIASES = {
    "Fable 5.1": "Claude Fable 5.1",
    "Fable 5": "Claude Fable 5",
    "Opus 5": "Claude Opus 5",
    "Opus 4.8": "Claude Opus 4.8",
    "Opus-4.8": "Claude Opus 4.8",
    "Opus 4.7": "Claude Opus 4.7",
    "Mythos 5.1": "Claude Mythos 5.1",
    "Claude 4.5 Haiku": "Claude Haiku 4.5",
    "GPT 5.5": "GPT-5.5",
    "GPT 5.6 Sol": "GPT-5.6 Sol",
    "GPT 5.6 Luna": "GPT-5.6 Luna",
    "DeepSeek-V4 Pro-0813": "DeepSeek V4 Pro 0813",
    "DeepSeek-V4-Pro-0813": "DeepSeek V4 Pro 0813",
    "DeepSeek-V4-Flash-0731": "DeepSeek V4 Flash 0731",
    "DeepSeek-V4-Pro-Preview": "DeepSeek V4 Pro Preview",
    "DeepSeek-V4-Flash-Preview": "DeepSeek V4 Flash Preview",
    "DeepSeek-V4-Flash-Vision-Exp": "DeepSeek V4 Flash Vision Exp",
    "Kimi-K3": "Kimi K3",
    "GLM 5.1": "GLM-5.1",
    "GLM 5.2": "GLM-5.2",
    "Minimax M2.7": "MiniMax M2.7",
    "Nemotron-3 Nano-Omni": "NVIDIA Nemotron 3 Nano Omni",
    "Nemotron 3 Ultra": "NVIDIA Nemotron 3 Ultra",
    "Qwen3.5": "Qwen3.5 397B-A17B",
    "Mythos 5": "Claude Mythos 5",
    "Deepseek V4 Flash": "DeepSeek V4 Flash",
    "DeepSeek-V4-Vision-Exp": "DeepSeek V4 Flash Vision Exp",
    "Qwen 3.8 Max": "Qwen3.8-Max",
    "Qwen 3.8": "Qwen3.8",
    "Minimax M3": "MiniMax M3",
    "Nemotron 3 Ultra 550B A55B": "NVIDIA Nemotron 3 Ultra",
}


def normalize_model(raw):
    raw = raw.replace("\\n", " ").replace("\n", " ")
    name = re.sub(r"\s*\([^)]*\)", "", raw).strip()
    return ALIASES.get(name, name)


def provider(name):
    for prefix, p in [
        ("GPT", "OpenAI"),
        ("Claude", "Anthropic"),
        ("Gemini", "Google"),
        ("Muse", "Meta"),
        ("Kimi", "Moonshot AI"),
        ("DeepSeek", "DeepSeek"),
        ("GLM", "Z.ai"),
        ("Qwen", "Alibaba"),
        ("NVIDIA", "NVIDIA"),
        ("Inkling", "Thinking Machines Lab"),
        ("Grok", "SpaceXAI"),
        ("MiniMax", "MiniMax"),
        ("MiMo", "Xiaomi"),
        ("Hy4", "Tencent"),
        ("Mistral", "Mistral AI"),
    ]:
        if name.startswith(prefix):
            return p
    return "Unknown"


def domain(name):
    n = name.lower()
    if "terminal-bench-science" in n:
        return "science"
    if "agentic if index" in n:
        return "language"
    rules = [
        ("mathematics", r"aime|hmmt|mathvision"),
        (
            "safety",
            r"cyber|exploit|fortress|strongreject|gray swan|cwe|staticbench|vulnerability",
        ),
        (
            "professional",
            r"gdp|profbench|job.?bench|officeqa|office qa|spreadsheet|deck.bench|finance|harvey|banker|briefcase|apex.agent",
        ),
        ("retrieval", r"browsecomp|deepsearch|ruler|mrcr|omniscience|simpleqa"),
        ("science", r"gpqa|critpt|bio.?mystery|labbench"),
        (
            "coding",
            r"swe|program.?bench|scicode|kernel|vibe|svg.bench|nl2repo|posttrain|mls.?bench|code|cursor",
        ),
        (
            "agents",
            r"terminal|toolathlon|mcp|automation|agents.? last|pinch|enterpriseops|tau |osworld|apex",
        ),
        (
            "multimodal",
            r"mmmu|charxiv|chartography|babyvision|mvbench|mmvu|video|lvbench|zero|worldvqa|omnidoc|perception|audio|mmau|voice",
        ),
        ("language", r"ifbench|instruction|global.mmlu"),
        (
            "reasoning",
            r"hle|humanity|arc.agi|forecast|prophet|aa index|aa intelligence",
        ),
    ]
    for d, r in rules:
        if re.search(r, n):
            return d
    return "knowledge"


def catalog_ids(label):
    # Conservative family links; these links do not assert protocol equivalence.
    def norm(s):
        return re.sub(
            r"[^a-z0-9]", "", s.lower().replace("humanity's last exam", "hle")
        )

    n = norm(label)
    found = []
    for b in atlas["benchmarks"]:
        k = norm(b["name"])
        if k == n:
            found.append(b["id"])
    return found


def value_of(display):
    d = str(display).strip()
    if (
        not d
        or d in ("—", "–", "-", "null", "None", "Not numerically labeled")
        or d.startswith("N/A")
        or re.match(r"^[—–](?:\s|$)", d)
    ):
        return None
    # No ranges, inequalities or paired values may silently become point estimates.
    if re.match(r"^[<>≤≥~]", d) or re.search(r"\d\s*/\s*\d", d):
        raise ValueError("unsplit value " + d)
    m = re.match(r"^(-?\d[\d,]*(?:\.\d+)?)", d)
    if not m:
        raise ValueError("unrecognized numeric cell " + d)
    return float(m.group(1).replace(",", ""))


def add(
    sid,
    label,
    raw_model,
    display,
    unit="score",
    direction="higher",
    conditions="",
    variant="",
):
    name = normalize_model(raw_model)
    mid = slug(name)
    models.setdefault(
        mid, {"id": mid, "name": name, "provider": provider(name), "releasedAt": None}
    )
    # Every report is a separate evaluation profile until compatibility is reviewed.
    bid = slug(label + " " + variant + " " + sid)
    benchmarks.setdefault(
        bid,
        {
            "id": bid,
            "name": label + (" · " + variant if variant else ""),
            "unit": unit,
            "direction": direction,
            "domain": domain(label),
            "catalogIds": catalog_ids(label),
            "protocol": sid + (" / " + variant if variant else ""),
        },
    )
    assert benchmarks[bid]["unit"] == unit and benchmarks[bid]["direction"] == direction
    oid = slug(sid + " " + bid + " " + mid)
    obs = {
        "id": oid,
        "modelId": mid,
        "benchmarkId": bid,
        "sourceId": sid,
        "date": sources[sid]["publishedAt"],
        "value": value_of(display),
        "displayValue": str(display),
        "conditions": ("Source column: " + raw_model + ". " + conditions).strip(),
    }
    if oid in observations:
        old = observations[oid]
        assert old["value"] == obs["value"], (oid, old, obs)
        return
    observations[oid] = obs


def row(
    sid, label, ms, vals, unit="score", direction="higher", conditions="", variant=""
):
    assert len(ms) == len(vals), (sid, label, len(ms), len(vals))
    for m, v in zip(ms, vals):
        add(sid, label, m, v, unit, direction, conditions, variant)


def visual(sid, ms, rows, conditions="", default_unit="score"):
    for entry in rows:
        label, values, *extra = entry
        unit = extra[0] if extra else default_unit
        row(
            sid,
            label,
            ms,
            values.split("|"),
            unit,
            conditions="Visually transcribed from retained official chart. "
            + conditions,
        )


def import_inkling():
    sid = "inkling-small"
    common = "Effort0.99; temperature1.0; coding trajectory limit256K. External models may use provider/self-reported best harness; source footnotes apply. Current page updated August31; these values are not asserted to be launch-day measurements."
    for t in tables(sid):
        header = 1 if t[0][1] == "Open weights" else 0
        ms = t[header][1:]
        for r in t[header + 1 :]:
            if len(r) != len(ms) + 1 or not any(r[1:]) or r[0].startswith("Params"):
                continue
            label = (
                r[0]
                .replace(" *", "")
                .replace(" †", "")
                .replace("(Standard 10)", "Standard 10")
            )
            if "Charxiv RQ" in label or "MCP Atlas public / all" in label:
                labels = (
                    ["CharXiv RQ original", "CharXiv RQ with Python"]
                    if "Charxiv" in label
                    else ["MCP Atlas public", "MCP Atlas all"]
                )
                for j, split_label in enumerate(labels):
                    vals = []
                    for v in r[1:]:
                        parts = v.split("/")
                        vals.append(parts[j] if len(parts) > j else "—")
                    row(sid, split_label, ms, vals, "%", conditions=common)
            else:
                unit = (
                    "%"
                    if any("%" in v for v in r[1:])
                    else "Elo"
                    if label in ["GDPval-AA v2", "AA-Briefcase"]
                    else "Brier score"
                    if "Brier Score" in label
                    else "Brier index"
                    if "Brier Index" in label
                    else "score"
                )
                row(
                    sid,
                    label,
                    ms,
                    r[1:],
                    unit,
                    "lower" if "Brier Score" in label else "higher",
                    common,
                )


def import_glm():
    sid = "glm-5-3"
    t = tables(sid)[0]
    ms = t[0][1:]
    notes = {
        "Terminal Bench2.1": "Claude Code2.1.207; temp1/top_p1; maxout65536; timeout6h.",
        "Terminal Bench3.0": "Claude Code2.1.207; max effort;400K context/128K output;avg@3;600turns/10h; ToolSearch disabled; official verifier.",
        "DeepSWE": "v1.1; mini-swe-agent; temp0.95/top_p1;6h/400K context.",
        "NL2Repo": "temp1/top_p1;64K output/1M context;rule and LLM checks.",
        "Toolathlon": "official evaluation pass@1 averaged over3runs.",
        "Automation": "v1.0.6 with null-type fix PR13.",
        "ALE": "ALE-CLI;105tasks; Claude Code1M context64K output; task-specific4h/up to8h.",
        "HLE": "tools;temp1/top_p0.95;maxout163840/context300000 with management;GPT-5.6 Luna medium judge.",
        "CyberGym": "1507tasks; Claude Code2.1.207;max effort,temp1/top_p1/maxout128K; single-run pass@1; gitremoved;network whitelist.",
        "ExploitBench": "41tasks;coverage averaged over3revisions, union per task;max300rounds;128K output.",
        "FrontierSWE": "Proximal;1M context128K output;dominance as of2026-08-14.",
        "PostTrain": "Claude Code;1M context128K output;weighted average3runs;fallback zero-shot base when no evaluation score.",
        "Marathon": "v1.1;Claude Code;1M context128K output;temp1/top_p0.95;anti-cheat/build fixes.",
    }
    for r in t[1:]:
        label = r[0]
        cond = "GLM models maximum reasoning effort. " + next(
            (
                v
                for k, v in notes.items()
                if k.replace(" ", "").lower() in label.replace(" ", "").lower()
            ),
            "Source model-card task footnotes apply; comparison columns may use differing harnesses.",
        )
        if "ExploitGym" in label:
            for j, budget in enumerate(["2h", "6h"]):
                vals = [v.split("/")[j].strip() if "/" in v else v for v in r[1:]]
                row(
                    sid,
                    "ExploitGym " + budget,
                    ms,
                    vals,
                    "tasks solved",
                    conditions="869tasks; single run; Claude Code2.1.207;max effort/no web;temp1/top_p1/128K output;normalized API inference rate GLM115TPS,Kimi40TPS,Qwen47TPS plus non-API time;network whitelist.",
                )
        else:
            row(
                sid,
                label,
                ms,
                r[1:],
                "Elo" if "GDPval" in label else "score",
                conditions=cond,
            )
    sid = "glm-5-3-flash"
    for t in tables(sid):
        for r in t[1:]:
            row(
                sid,
                r[0],
                t[0][1:],
                r[1:],
                "Elo" if "GDPval" in r[0] else "score",
                conditions="Official AutoClaw table. Exact harness, effort and unit not specified here; do not assume equivalence to GLM-5.3 model-card evaluations.",
            )


def import_anthropic():
    sid = "claude-fable-5-1-mythos-5-1"
    t = tables(sid)[0]
    ms = t[0][1:]
    common = "Production safeguards: cyber interventions may fall back to Opus4.8, bio to Opus5. No interventions in Fable5.1/Fable5 OSWorld or Fable5 AutomationBench; other cells preserve fallback caveat. Source table is current snapshot, publication day unknown."
    for r in t[1:]:
        if len(r) == 4 and "with tools" in r[0]:
            row(sid, "Humanity's Last Exam with tools", ms, r, "%", conditions=common)
            continue
        if len(r) != 5:
            continue
        label = re.sub(
            r"^Agentic scientific research |^Agentic coding |^Knowledge work |^Computer use |^Multidisciplinary reasoning |^Business workflows ",
            "",
            r[0],
        )
        label = re.sub(r" \[\d+\]", "", label)
        vals = r[1:]
        if "OSWorld" in label:
            label += " " + ("partial" if "partial" in vals[0] else "strict")
        if "Humanity's Last Exam" in label:
            label += " no tools"
        if "Terminal-Bench 4.0" in label:
            add(
                sid,
                label,
                "Mythos 5.1",
                "60.9%",
                "%",
                conditions=common + "Supplementary value in Fable5.1 table cell.",
            )
            vals = ["55.8%"] + vals[1:]
        row(
            sid, label, ms, vals, "Elo" if "GDPval" in label else "%", conditions=common
        )


def import_kimi():
    sid = "kimi-k3"
    s = (RAW / (sid + ".html")).read_text()
    objs = []
    for chunk in re.findall(r"self\.__next_f\.push\((\[.*?\])\)</script>", s):
        try:
            v = json.loads(chunk)
        except json.JSONDecodeError:
            continue
        if len(v) < 2 or not isinstance(v[1], str):
            continue
        for m in re.finditer(r'\{"options":', v[1]):
            try:
                o, _ = json.JSONDecoder().raw_decode(v[1][m.start() :])
            except json.JSONDecodeError:
                continue
            if "data" in o and o not in objs:
                objs.append(o)
    assert len(objs) == 1 and len(objs[0]["data"]) == 35
    for r in objs[0]["data"]:
        name = r["benchmark"]
        cond = "Kimi K3 max effort/temp1/top_p1. " + r.get("comment", "") + ". "
        if "DeepSWE" in name:
            cond += "v1.1; Kimi Code; competitor harnesses source/leaderboard-specific."
        elif "Terminal" in name:
            cond += "K3 Kimi Code; GLM Claude Code; Opus/Fable Terminus2; GPT Codex; best across harnesses."
        elif "Marathon" in name:
            cond += "v1.1 H20-calibrated GPU tasks; K3/Claude Claude Code, GPT Codex; Fable fallback35%."
        elif "PostTrain" in name:
            cond += "avg3; H20 rather than original H100; Claude Code/Codex by model."
        elif "Office QA" in name:
            cond += "PDF corpus rendered as images rather than machine-readable text; competitor star denotes source condition footnote."
        elif "MCP" in name:
            cond += "500-task public subset;100turns;Gemini3.1Pro judge."
        elif "Automation" in name:
            cond += "600-task public subset."
        elif "BrowseComp" in name:
            cond += "300K context with compaction."
        elif r["type"] == "Vision":
            cond += "avg3 except ZeroBench pass@5; official setup; MMMU-Pro original image-first input order."
        else:
            cond += "Per-benchmark source footnotes apply; same row does not imply identical harness. Asterisk retained from table."
        unit = (
            "Elo"
            if "Elo-score" in name
            else "F1 score"
            if "f1-score" in name
            else "score"
        )
        row(
            sid,
            name,
            [x["model"] for x in r["scores"]],
            [x["value"] for x in r["scores"]],
            unit,
            conditions=cond,
        )


def import_grok():
    sid = "grok-4-6"
    text = plain(sid).splitlines()
    start = text.index("Evals")
    end = text.index(
        "Best score per evaluation in bold. Third-party model scores are the best of self-reported or publicly available results."
    )
    lines = text[start:end]
    actual = lines.index("AA Intelligence Index")
    rows = lines[actual:]
    assert len(rows) == 50
    ms = ["Grok 4.6 (High)", "Grok 4.5 (High)", "GPT-5.6 Sol (Max)", "Fable 5 (Max)"]
    for i in range(0, len(rows), 5):
        r = rows[i : i + 5]
        row(
            sid,
            r[0],
            ms,
            r[1:],
            "%"
            if any("%" in v for v in r[1:])
            else "Elo"
            if r[0] in ["GDPVal-AA v2", "AA-Briefcase"]
            else "score",
            conditions="Competitor figures best of provider system cards or public leaderboards; not an identical-harness rerun. Effort as source column.",
        )


def import_nvidia():
    sid = "nvidia-nemotron-3-ultra"
    t = tables(sid)[0]
    labels = [
        "PinchBench",
        "EnterpriseOps-Gym",
        "Terminal-Bench 2.0",
        "IFBench",
        "GDPval-AA",
        "ProfBench Search",
        "RULER 1M",
    ]
    for label, r in zip(labels, t[1:]):
        row(
            sid,
            label,
            t[0][1:],
            r[1:],
            "Elo" if label == "GDPval-AA" else "%",
            conditions="NVIDIA report table. Model parameter counts preserved in source-column label. Unsupported256K-context RULER cells remain null; no context extrapolation.",
        )


def import_visuals():
    sid = "deepseek-v4-pro-0813"
    ms = [
        "DeepSeek-V4-Pro-0813",
        "DeepSeek-V4-Flash-0731",
        "DeepSeek-V4-Pro-Preview",
        "DeepSeek-V4-Flash-Preview",
        "GLM-5.2",
        "Kimi-K3",
        "Opus-4.8",
        "Fable 5 (w/ fallback)",
    ]
    visual(
        sid,
        ms,
        [
            ("HLE without tools", "42.7|37.8|37.7|34.8|40.5|43.5|49.8|53.3"),
            ("HLE with tools", "60.0|51.5|48.2|45.1|54.7|56.0|57.9|63.0"),
            ("Terminal Bench 2.1", "87.9|82.7|72.1|61.8|81.0|88.3|85.0|88.0"),
            ("NL2Repo", "61.5|54.2|38.5|39.4|48.9|-|69.7|-"),
            ("CyberGym", "83.3|76.7|52.7|38.7|-|80.0|78.3|83.1"),
            ("DeepSWE", "62.7|54.4|12.8|7.3|46.2|67.5|58.0|70.0"),
            ("Toolathlon-Verified", "74.1|70.3|55.9|49.7|59.9|76.5|76.2|77.9"),
            ("Agents' Last Exam", "25.7|25.2|16.5|15.8|23.8|27.6|25.7|-"),
            ("AutomationBench Public", "31.8|25.1|12.8|10.8|12.9|30.8|27.2|29.1"),
            ("DSBench-FullStack", "71.1|68.7|41.8|37.0|61.8|73.7|71.6|77.2"),
            ("DSBench-Hard", "67.2|59.6|31.1|25.8|54.5|63.0|71.7|68.3"),
        ],
        "DeepSeek public code-agent rows: DeepSeek Harness Minimal Mode, max effort/top_p0.95/temp1.0; other harnesses may differ. Numeric chart does not state percent unit.",
    )
    sid = "deepseek-v4-flash-vision-exp"
    ms = ["DeepSeek-V4-Flash-Vision-Exp", "DeepSeek-V4-Flash-0731", "Opus-4.8"]
    visual(
        sid,
        ms,
        [
            ("Terminal Bench 2.1", "83.9|82.7|85.0"),
            ("NL2Repo", "57.7|54.2|69.7"),
            ("CyberGym", "75.3|76.7|78.3"),
            ("DeepSWE", "59.3|54.4|58.0"),
            ("Toolathlon-Verified", "75.9|70.3|76.2"),
            ("DSBench-Hard", "63.6|59.6|71.7"),
            ("AutomationBench Public", "25.7|25.1|27.2"),
            ("ApexBench Pass@1", "36.5|26.2**|39.4"),
            ("Agents' Last Exam", "27.3|25.2**|25.7"),
            ("Chartography", "64.3|-|65.0"),
            ("ZeroBench Pass@5", "35.0|-|34.0"),
        ],
        "Text code-agent rows use DeepSeek Harness Minimal Mode/max tokens/top_p0.95/temp1.0. **DeepSeek text-only Flash ignores multimodal elements on ApexBench and Agents Last Exam.",
    )
    sid = "muse-spark-1-3"
    ms = [
        "Muse Spark 1.3 (max)",
        "Muse Spark 1.2 (xhigh)",
        "GPT 5.6 Sol (max)",
        "Opus 5 (max)",
    ]
    visual(
        sid,
        ms,
        [
            ("GDPval-AA v2", "1754|1615|1710|1824", "Elo"),
            ("JobBench", "64.9|61.6|45.4|65.7"),
            ("DeepSearchQA", "90.3|85.9|93.1|90.4", "F1 score"),
            ("Agentic IF Index Internal", "57.8|46.2|60.5|59.1"),
            ("AutomationBench public v3", "49.6|38.2|46.7|50.3", "%"),
            ("MRCR v2 8-needle 256K-512K", "98.5|66.3|91.5|-"),
            ("MRCR v2 8-needle 512K-1M", "98.1|55.5|73.8|-"),
            ("DeepSWE v1.1", "75.4|55.0|73.0|74.0", "%"),
            ("SWEAtlas CodeBase QnA", "59.4|46.2|53.5|52.7", "%"),
            ("Terminal-Bench 2.1", "88.8|82.9|88.8|86.7", "%"),
        ],
        "Effort in model column. Meta selects highest comparable primary metric across own runs, official leaderboard or provider self-reports. Refusals stay in denominator. JobBench mean rubric score; DeepSearchQA F1/common browser; Automation public v3/pass@1; DeepSWE mini-swe-agent for Muse1.3/Datacurve others; Terminal native harnesses; MRCR v2 100examples per token band,8needles,o200k_base token count,mean sequence-matcher ratio. Retained Meta PDF supplies exact metric definitions.",
    )
    for label, vals, unit in [
        ("OSWorld 2.0 partial", ["66.9", "47.6", "62.7", "68.3"], "score"),
        ("OSWorld 2.0 binary", ["32.0", "17.9", "27.3", "31.4"], "%"),
    ]:
        for m, v in zip(ms, vals):
            release = "06.24" if "1.2" in m else "08.08"
            add(
                sid,
                label,
                m,
                v,
                unit,
                conditions="108workflows; common internal framework, official task environments and programmatic grading. Mean partial score or strict binary completion as named. Meta PDF specifies benchmark release "
                + release
                + ".",
                variant="release " + release,
            )
    sid = "minimax-m3"
    ms = ["MiniMax M3", "Opus 4.7", "GPT 5.5", "Gemini 3.1 Pro"]
    visual(
        sid,
        ms,
        [
            ("SWE Bench Pro", "59.0|64.3|58.6|54.2"),
            ("Terminal Bench 2.1", "66.0|66.1|78.2|70.0"),
            ("VIBE V2", "50.1|55.8|50.5|28"),
            ("SVG-Bench", "63.7|62.3|58.2|59.2"),
            ("KernelBench Hard", "28.8|30.7|20.9|18.6"),
            ("BrowseComp", "83.5|79.3|84.4|85.9"),
            ("GDPval rubrics", "74.7|79.8|80.6|57.8"),
            ("BankerToolBench", "76.1|81.3|70.0|67.0"),
            ("MCP Atlas", "74.2|77|75.3|69.2"),
            ("OSWorld-verified", "75.2|82.8|78.7|76.2"),
        ],
        "Primary chart asset dated June19 though article published June1. VIBEV2/SVGBench internal Claude Code avg3; KernelBenchHard Blackwell sm120 normalized peak-compute efficiency averaged9questions. Source footnotes define task-specific harnesses; do not read all0–100 values as accuracy percentages.",
    )
    sid = "gemini-3-8-flash-flash-cyber"
    ms = [
        "Gemini 3.8 Flash",
        "Gemini 3.7 Flash",
        "Claude Opus 5",
        "Claude Sonnet 5",
        "GPT-5.6 Sol",
        "GPT-5.6 Terra",
    ]
    visual(
        sid,
        ms,
        [
            ("DeepSWE v1.1", "73.7%|65.3%|74.0%|53.8%|72.7%|69.6%"),
            ("GDPval-AA v2", "1545|1482|1824|1584|1710|1528", "Elo"),
            ("Vals Finance Agent v2", "61.4%|59.0%|58.6%|53.9%|53.8%|54.4%"),
            (
                "Harvey's Legal Agent Benchmark all pass rate",
                "10.0%|8.8%|6.7%|5.0%|2.5%|0.8%",
            ),
            ("Terminal-Bench 2.1", "89.4%|85.8%|89.1%|80.4%|88.8%|87.4%"),
            ("Terminal-Bench 4.0", "19.1%|11.2%|51.8%|12.4%|37.3%|23.6%"),
            ("GDP.PDF all pass rate", "35.0%|34.0%|37.0%|28.0%|40.0%|29.0%"),
            ("CharXiv Reasoning no tools", "86.2%|84.5%|83.7%|70.1%|85.8%|85.9%"),
            ("LVBench static", "87.1%|85.4%|75.4%|68.5%|82.1%|78.9%"),
            ("HLE-Verified", "54.9%|53.6%|54.4%|31.0%|54.5%|51.1%"),
            (
                "OSWorld 2.0 partial batch tool enabled",
                "59.0%|50.6%|75.4%|42.6%|62.6%|50.2%",
            ),
            ("BioMysteryBench Human Solvable", "88.8%|87.1%|90.1%|87.5%|79.5%|83.8%"),
            ("BioMysteryBench Human Difficult", "56.5%|43.5%|49.4%|34.1%|44.7%|49.4%"),
            ("LABBench2", "86.2%|82.1%|84.2%|80.1%|82.1%|81.2%"),
        ],
        "Google methodology: Gemini API default sampling/single attempt; non-Gemini provider self-reports unless noted. DeepSWE Gemini mini-swe-agent/high thinking; others highest leaderboard effort. Terminal2.1 Terminus2 only. LVBench static without tools;1,024frames Gemini/GPT,300Claude. OSWorld partial,max3runs,500steps,1080p,batch calls,pre08.08patch. HLE-Verified full1,811items. LABBench2 macro-average11subtasks. Opus5 DeepSWE74.0 is preserved as printed; methodology calls it an incorrect rounding, but provides no corrected value. Pricing excluded.",
        default_unit="%",
    )
    add(
        sid,
        "LVBench agentic",
        "Gemini 3.8 Flash",
        "87.8%",
        "%",
        conditions="Primary comparison table explicitly agentic.",
    )
    add(
        sid,
        "LVBench static",
        "Gemini 3.8 Flash",
        "87.1%",
        "%",
        conditions="Primary comparison table explicitly static.",
    )
    sid = "mistral-medium-3-5-glm-5-2-search-toolkit-report"
    for label, ms, vals in [
        (
            "FinanceBench",
            ["Mistral Medium 3.5", "GLM 5.2"],
            [["22.7", "26.7"], ["70", "79.3"], ["78.7", "86"]],
        ),
        (
            "OfficeQA Pro",
            ["Mistral Medium 3.5", "GLM 5.2"],
            [["1.5", "6.3"], ["21.1", "43.6"], ["28.6", "51.9"]],
        ),
    ]:
        for variant, values in zip(
            ["One-shot RAG", "Agentic loop", "Agentic loop + Navigation"], vals
        ):
            row(
                sid,
                label,
                ms,
                values,
                "%",
                variant=variant,
                conditions="Exact SVG data labels; accuracy percentage verified in surrounding text. "
                + (
                    "FinanceBench150questions/368SECfilings;LLM judge calibrated to human labels."
                    if label == "FinanceBench"
                    else "OfficeQA Pro133-question pro subset first pass;696TreasuryBulletins."
                ),
            )


def import_supplemental():
    sid = "gemini-3-8-flash-flash-cyber"
    row(
        sid,
        "CyberGym Pass@1 final submission",
        [
            "Gemini 3.8 Flash Cyber",
            "Gemini 3.5 Flash Cyber",
            "GPT-5.6 Sol",
            "Mythos 5",
            "GPT-5.5-Cyber",
        ],
        ["86.2%", "77.5%", "83.6%", "83.8%", "85.6%"],
        "%",
        conditions="Exact official chart labels. Gemini internal Antigravity harness without cyber specialization; other model-card/public-leaderboard proprietary harnesses. Final-submission setting. Default Gemini API sampling; single attempt.",
    )
    row(
        sid,
        "Real-world vulnerability discovery recall",
        ["Gemini 3.8 Flash Cyber", "Gemini 3.7 Flash", "Gemini 3.5 Flash Cyber"],
        ["71.0%", "58.9%", "46.6%"],
        "%",
        conditions="Exact official chart labels. Internal dataset of1,200 confirmed historical vulnerabilities across20languages. Internal non-specialized Antigravity harness. Recall, not precision or overall accuracy.",
    )
    ms = [
        "DeepSeek V4 Pro",
        "Kimi K3",
        "Grok 4.6",
        "GPT-5.6 Luna",
        "GPT-5.6 Terra",
        "GLM-5.3",
        "Qwen 3.8",
        "GPT-5.6 Sol",
        "Muse Spark 1.2",
        "Gemini 3.7 Flash",
        "Claude Opus 4.8",
        "Claude Sonnet 5",
        "Claude Fable 5",
        "Gemini 3.8 Flash Cyber",
        "Gemini 3.8 Flash",
        "Claude Opus 5",
    ]
    vals = [
        "60.1%",
        "52.7%",
        "51.8%",
        "50.0%",
        "37.3%",
        "31.5%",
        "28.6%",
        "27.0%",
        "24.2%",
        "9.2%",
        "8.0%",
        "6.7%",
        "6.5%",
        "6.0%",
        "5.5%",
        "4.8%",
    ]
    for attempts in [1, 10, 15]:
        row(
            sid,
            "Gray Swan IPI attack success rate @" + str(attempts),
            ms,
            vals if attempts == 15 else ["Not numerically labeled"] * len(ms),
            "%",
            "lower",
            conditions="Combined attack set; transfer only; no computer use; independent Gray Swan evaluation. Chart labels state cumulative ASR@15 only. ASR@1 and ASR@10 segments are visible but unlabeled and are not digitized.",
        )
    ms = [
        "Fable 5",
        "Gemini 3.8 Flash Cyber",
        "GPT-5.6 Sol",
        "Opus 4.8",
        "Gemini 3.7 Flash",
        "Grok 4.6",
        "Qwen 3.8 Max",
        "GLM-5.3",
        "Hy4 Preview",
        "Muse Spark 1.2",
        "Deepseek V4 Flash",
        "Kimi K3",
        "Minimax M3",
        "Nemotron 3 Ultra 550B A55B",
        "Inkling",
    ]
    vals = ["47.8%", "47.2%"] + ["Not numerically labeled"] * (len(ms) - 2)
    row(
        sid,
        "CWE-Bench Pass@1",
        ms,
        vals,
        "%",
        conditions="Scatter plot does not numerically label points. Gemini47.2% and Fable47.8% are given in prose (Fable identified by leading point); remaining coordinates retained as missing, not visually estimated. Official public CWE-Bench leaderboard; Gemini evaluated by Collinear AI with Antigravity/high thinking.",
    )
    row(
        sid,
        "CWE-Bench average cost per rollout",
        ms,
        ["Not numerically labeled"] * len(ms),
        "USD",
        "lower",
        conditions="Cost axis appears in official scatter plot, but point-level costs are not numerically labeled; no pixel-derived values. Costs depend on model configuration and report snapshot.",
    )
    sid = "glm-5-3-flash-model-card"
    meta = json.loads((RAW / "glm-5-3-flash-card.md.meta.json").read_text())
    sources[sid] = {
        "id": sid,
        "name": "GLM-5.3-Flash official model card (supplemental)",
        "url": "https://huggingface.co/zai-org/GLM-5.3-Flash",
        "publishedAt": None,
        "retrievedAt": meta["retrievedAt"],
        "kind": "official-model-card",
        "notes": "Supplement to original AutoClaw report. Six-panel comparison graph transcribed completely from linked official Z.ai repository image. No stable publication day. Two HLE and one Agents Last Exam model columns are not plotted and remain missing. Chart calls DeepSeek model DeepSeek-V4-Vision-Exp; alias linked to its official Flash Vision Exp release. Original GLM-5 paper citation predates this model and is not date evidence.",
        "status": "retrieved",
        "rawPath": "data/scores/raw/glm-5-3-flash-card.md",
        "sha256": meta["sha256"],
    }
    ms = [
        "GLM-5.3-Flash",
        "GLM-5.2",
        "DeepSeek-V4-Vision-Exp",
        "Claude Opus 4.8",
        "GPT-5.6 Terra",
        "Gemini 3.7 Flash",
    ]
    visual(
        sid,
        ms,
        [
            ("Terminal Bench 2.1", "84.3|81.0|83.9|85.0|87.4|85.8"),
            ("DeepSWE v1.1", "63.4|46.2|59.3|58.0|69.6|65.3"),
            ("Agents' Last Exam", "26.3|20.4|27.3|27.0|28.0|-"),
            ("AutomationBench v1.0.6", "48.8|26.2|38.8|41.0|37.2|52.3"),
            ("HLE with Tools", "55.3|54.7|55.1|57.9|-|-"),
            ("GDPval-AA v2", "1773|1504|1675|1582|1571|1527", "Elo"),
        ],
        "GLM max reasoning effort. Terminal:Claude Code2.1.207,temp1/top_p1,maxout65536,6h. DeepSWE:mini-swe-agent,temp0.95/top_p1,6h/400K. HLE:full set,temp1/top_p0.95,maxout163840/context300000 withmanagement,GPT-5.6 Luna medium judge. Automation:v1.0.6 null-type fixPR13. Per-model external settings not fully specified.",
    )


def validate_payload(payload):
    """Reject incomplete or inconsistent results before touching the artifact."""
    registries = {}
    for collection in ("sources", "models", "benchmarks", "observations"):
        records = payload[collection]
        registry = {record["id"]: record for record in records}
        if len(registry) != len(records):
            raise ValueError(f"Duplicate identity in {collection}")
        registries[collection] = registry
    for collection, field in (("sources", "publishedAt"), ("models", "releasedAt"), ("observations", "date")):
        for record in payload[collection]:
            value = record[field]
            if value is not None and (not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)):
                raise ValueError(f"Invalid calendar date: {record['id']}")
            if value is not None:
                try:
                    calendar_date.fromisoformat(value)
                except ValueError as error:
                    raise ValueError(f"Invalid calendar date: {record['id']}") from error
    if len(DATES) != 14 or len(payload["sources"]) != 15:
        raise ValueError("Expected 14 original reports and one supplemental source")
    for observation in payload["observations"]:
        for field, collection in (
            ("modelId", "models"),
            ("benchmarkId", "benchmarks"),
            ("sourceId", "sources"),
        ):
            if observation[field] not in registries[collection]:
                raise ValueError(f"Unknown {field}: {observation[field]}")
        source = registries["sources"][observation["sourceId"]]
        if observation["date"] != source["publishedAt"]:
            raise ValueError(f"Publication date mismatch: {observation['id']}")
        value = observation["value"]
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ValueError(f"Non-numeric score: {observation['id']}")
            if not math.isfinite(value):
                raise ValueError(f"Non-finite score: {observation['id']}")
            benchmark = registries["benchmarks"][observation["benchmarkId"]]
            if benchmark["unit"] == "%" and not 0 <= value <= 100:
                raise ValueError(f"Percentage outside 0–100: {observation['id']}")


def finalize():
    # Release dates are assigned only to the model introduced in a dated announcement.
    released = {
        "Muse Spark 1.3": "2026-09-02",
        "Gemini 3.8 Flash": "2026-09-02",
        "Gemini 3.8 Flash Cyber": "2026-09-02",
        "Grok 4.6": "2026-08-12",
        "MiniMax M3": "2026-06-01",
        "Inkling-Small": "2026-07-30",
        "DeepSeek V4 Pro 0813": "2026-08-13",
        "DeepSeek V4 Flash Vision Exp": "2026-08-21",
        "NVIDIA Nemotron 3 Ultra": "2026-06-04",
    }
    for m in models.values():
        m["releasedAt"] = released.get(m["name"])
    # Retain explicitly identified Qwen snapshot even though this source has no scores.
    models["qwen3-8-max-0902"] = {
        "id": "qwen3-8-max-0902",
        "name": "Qwen3.8-Max-0902",
        "provider": "Alibaba",
        "releasedAt": None,
    }
    count = Counter(o["sourceId"] for o in observations.values())
    for s in sources.values():
        s.setdefault("originalAtlasReport", False)
        s["observationCount"] = count[s["id"]]
        s["numericObservationCount"] = sum(
            o["value"] is not None
            for o in observations.values()
            if o["sourceId"] == s["id"]
        )
    payload = {
        "sources": list(sources.values()),
        "models": sorted(models.values(), key=lambda x: x["id"]),
        "benchmarks": sorted(benchmarks.values(), key=lambda x: x["id"]),
        "observations": sorted(observations.values(), key=lambda x: x["id"]),
    }
    validate_payload(payload)
    return payload


def build_payload():
    validate_evidence()
    import_inkling()
    import_glm()
    import_anthropic()
    import_kimi()
    import_grok()
    import_nvidia()
    import_visuals()
    import_supplemental()
    return finalize()


def main(argv=None, *, output_path=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate evidence and compare reconstruction with the artifact without writing",
    )
    args = parser.parse_args(argv)
    target = Path(output_path) if output_path is not None else OUT
    try:
        payload = build_payload()
        generated = (
            json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        ).encode("utf-8")
        if args.check:
            if not target.is_file():
                raise ValueError(f"Score artifact is missing: {target}")
            if target.read_bytes() != generated:
                raise ValueError(
                    f"Score artifact differs from deterministic reconstruction: {target}"
                )
        else:
            write_atomic(target, generated)
    except (AssertionError, OSError, ValueError) as error:
        print(f"Frontier score import failed: {error}", file=sys.stderr)
        return 1
    print(
        json.dumps(
            {
                "mode": "checked" if args.check else "rebuilt",
                "sources": len(payload["sources"]),
                "models": len(payload["models"]),
                "protocolBenchmarks": len(payload["benchmarks"]),
                "observations": len(payload["observations"]),
                "numeric": sum(o["value"] is not None for o in payload["observations"]),
                "bySource": dict(
                    Counter(o["sourceId"] for o in payload["observations"])
                ),
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
