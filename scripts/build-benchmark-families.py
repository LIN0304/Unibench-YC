#!/usr/bin/env python3
"""Build the benchmark family file the Benchmark graph reads (SPEC §4.1, §7.3).

    data/benchmarks/curator.json        curated base: families, versions,
                                        tracks, implementations, aliases
    data/history/benchmark-families.json the imported, checked history
    data/raw/atlas.json, data/reviews/*  the catalog, seeds and Epoch reviews
          │
          ▼
    data/benchmarks/families.json        families with their checked dates
    data/benchmarks/record-families.json {recordId: [familyId, label]}

Dates come only from history records; the curator never writes one, and the
build never overwrites a curated date. A history version the curator does not
have is added only when a sourced check confirmed that it exists, which is
why FrontierMath v3 and v4 stay out today (D-17).

``--seed-curator`` writes ``curator.json`` once from the catalog with the
family rule below (benchmarks-data §5) and the curator decisions listed in
``CURATOR_DECISIONS``. After that the file is edited by hand, never
regenerated, so re-running the seed refuses to overwrite it without
``--force``.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipeline_io import write_atomic  # noqa: E402

CURATOR = ROOT / "data/benchmarks/curator.json"
HISTORY = ROOT / "data/history/benchmark-families.json"
ATLAS = ROOT / "data/raw/atlas.json"
SEEDS = ROOT / "data/reviews/research-seeds.json"
REVIEWS = ROOT / "data/reviews/epoch-reviews.json"
OUT = ROOT / "data/benchmarks/families.json"
RECORD_OUT = ROOT / "data/benchmarks/record-families.json"
DEFAULT_DRAFT = ROOT / ".cache/redesign/scratch/benchmarks-data/families.draft.json"


class BuildError(ValueError):
    """An invariant of §7.3 failed; nothing is written."""


# ------------------------------------------------------------------ family rule
# A port of benchmarks-data §5 (the prototype derive_families.py). The alias
# table is data (curator.json "aliases" and "aliasLabels"); the patterns below
# are code, mirrored in src/lib/benchmarkGraph.ts (familyKeyOf). A test runs
# both over every catalog name.

IMPL_SUFFIX = re.compile(r"\s*(?:—\s*(?P<a>Inspect|Vals|AA|Perplexity search_evals|author)|-(?P<b>AA))$")
REPORT_PREFIX = re.compile(r"^OpenAI Astra\s*—\s*")
INTERNAL = re.compile(r"\s*\((?:Internal)\)\s*$|\s+internal port$|^Internal\b", re.I)
TRACK_HUBS = {
    "swe-atlas", "prbench", "audiomultichallenge", "arena-image-edit", "arena-text",
    "arena-vision", "arena-agent", "designarena", "humanity-s-last-exam", "swe-bench-pro",
    "swe-bench", "monitorbench", "vals-rsi", "frontiermath", "aa-text-to-speech",
    "aa-speech-to-text", "hle", "kernelbench", "patcheval", "narcbench",
}
PREFIX_FAMILIES = [
    (re.compile(r"^Arena (?!Image Edit)"), "lmarena"),
    (re.compile(r"^Arena Image Edit"), "lmarena"),
    (re.compile(r"^AA (Text|Image|Speech)"), "aa-media-arenas"),
    (re.compile(r"^Inspect India "), "inspect-india"),
    (re.compile(r"^GDM (Dangerous|Self|Stealth)"), "gdm-dangerous-capabilities"),
    (re.compile(r"^CyberSecEval "), "cyberseceval"),
    (re.compile(r"^LAB-Bench"), "lab-bench"),
    (re.compile(r"^LongMemEval"), "longmemeval"),
    (re.compile(r"^Public Benefits Bench"), "public-benefits-bench"),
    (re.compile(r"^AIME"), "aime"),
    (re.compile(r"^DesignArena"), "designarena"),
]
VERSION_RES = [
    (re.compile(r"^(?P<base>ARC-AGI)-(?P<v>\d)$"), "version-of"),
    (re.compile(r"^(?P<base>FrontierMath) (?P<v>Tier \d v\d)$"), "version-of"),
    (re.compile(r"^(?P<base>.+?)[ -](?P<v>(?:19|20)\d\d)$"), "edition-of"),
    (re.compile(r"^(?P<base>.+?)-(?P<v>V\d+)$"), "version-of"),
    (re.compile(r"^(?P<base>.+?)\s+(?P<v>v?\d+(?:\.\d+)+)$"), "version-of"),
    (re.compile(r"^(?P<base>.+?)\s+(?P<v>v\d+)$"), "version-of"),
    (re.compile(r"^(?P<base>.+?)\s+(?P<v>\d{1,2})$"), "version-of"),
    (re.compile(r"^(?P<base>Intelligence Index) (?P<v>v[\d.]+)$"), "version-of"),
]
# Names that end like a version but are not one (MATH-500, SycoBench-600 …).
VERSION_GUARD = re.compile(r"^(MATH|SycoBench|OR-Bench Hard|Safe Completions for Users Under)")


def norm(text: str) -> str:
    return unicodedata.normalize("NFKC", text).replace("’", "'").replace("–", "-").strip()


def slug(text: str) -> str:
    text = norm(text).lower()
    text = text.replace("τ", "tau").replace("²", "2").replace("³", "3").replace("^", "")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def derive(name: str, aliases: dict, alias_labels: dict) -> dict:
    """The family, label and relation the name rule gives a catalog name."""
    n = norm(name)
    impl, internal = None, False
    if REPORT_PREFIX.search(n):
        n = REPORT_PREFIX.sub("", n)
    match = IMPL_SUFFIX.search(n)
    if match:
        impl = match.group("a") or match.group("b")
        n = n[: match.start()].strip()
    if INTERNAL.search(n):
        internal = True
        n = re.sub(r"\s*\(Internal\)\s*$", "", n, flags=re.I).strip()
    track = None
    if " — " in n:
        left, right = n.split(" — ", 1)
        if slug(left) in TRACK_HUBS or slug(left) in aliases:
            n, track = left.strip(), right.strip()
    version, relation, base = None, None, n
    for pattern, rel in VERSION_RES:
        found = pattern.match(base)
        if found and not VERSION_GUARD.match(base):
            base, version, relation = found.group("base").strip(), found.group("v"), rel
            break
    key = slug(base)
    family = aliases.get(key)
    if family is not None:
        label_info = alias_labels.get(key)
        if label_info:
            label, rel = label_info["label"], label_info["relation"]
            if not version:
                version, relation = label, rel
            else:
                version = f"{label} {version}"
    if family is None:
        for pattern, prefix_family in PREFIX_FAMILIES:
            if pattern.search(norm(name)):
                family = prefix_family
                break
    if family is None:
        family = key
    if track:
        version = f"{version} · {track}" if version else track
        relation = relation or "track-of"
    core_relation = relation or "same"
    if impl:
        relation = "implements"
    return {
        "family": family,
        "base": base,
        "label": version,
        "relation": relation or "same",
        "coreRelation": core_relation,
        "impl": impl,
        "internal": internal,
    }


# ------------------------------------------------------------- curator seeding
# The prototype's reviewed alias table (benchmarks-data §5 step 6), written
# into curator.json once; from then on curator.json is the source.
SEED_ALIASES = {
    "terminal-bench-family": ("terminal-bench", None, "hub"),
    "terminal-bench-hard": ("terminal-bench", "Hard (AA)", "variant-of"),
    "humanity-s-last-exam": ("hle", None, "same"),
    "hle": ("hle", None, "same"),
    "hle-verified": ("hle", "Verified", "version-of"),
    "intelligence-index": ("aa-intelligence-index", None, "same"),
    "artificial-analysis-intelligence-index": ("aa-intelligence-index", None, "same"),
    "aa-intelligence-index": ("aa-intelligence-index", None, "same"),
    "aa-coding-agent-index": ("aa-coding-agent-index", None, "same"),
    "tau2-bench": ("tau-bench", "τ²", "version-of"),
    "tau2-bench-telecom": ("tau-bench", "τ² Telecom", "track-of"),
    "tau3-bench": ("tau-bench", "τ³", "version-of"),
    "tau3-banking": ("tau-bench", "τ³ Banking", "track-of"),
    "osworld-osworld-verified": ("osworld", "1 / Verified", "version-of"),
    "osworld": ("osworld", None, "same"),
    "swe-bench": ("swe-bench", None, "same"),
    "swe-bench-verified": ("swe-bench", "Verified", "subset-of"),
    "swe-bench-lite": ("swe-bench", "Lite", "subset-of"),
    "swe-bench-multilingual": ("swe-bench", "Multilingual", "variant-of"),
    "swe-bench-multimodal": ("swe-bench", "Multimodal", "variant-of"),
    "swe-bench-pro": ("swe-bench-pro", None, "same"),
    "gpqa-diamond": ("gpqa", "Diamond", "subset-of"),
    "math-500": ("math", "MATH-500", "subset-of"),
    "mmmu-pro": ("mmmu", "Pro", "variant-of"),
    "simpleqa-simpleqa-verified": ("simpleqa", "original + Verified", "same"),
    "webarena-webarena-x-hub": ("webarena", None, "hub"),
    "webarenaverified": ("webarena", "Verified", "variant-of"),
    "mteb-mmteb": ("mteb", None, "same"),
    "mteb-task-and-benchmark-registry": ("mteb", "registry", "hub"),
    "sre-bench": ("sre-bench", None, "same"),
    "enterprise-ops-gym": ("enterpriseops-gym", None, "same"),
    "enterpriseops-gym": ("enterpriseops-gym", None, "same"),
    "fortress": ("fortress", None, "same"),
    "harvey-legal-agent-benchmark": ("harvey-lab", None, "same"),
    "harvey-lab": ("harvey-lab", None, "same"),
    "rsi-index": ("vals-rsi", None, "same"),
    "vals-rsi": ("vals-rsi", None, "same"),
    "simpleqa": ("simpleqa", None, "same"),
    "lingoly-lingoly-too": ("lingoly", None, "same"),
    "tau-tau-bench-hyper-tau-bench": ("hyper-tau-bench", None, "same"),
    "aime": ("aime", None, "same"),
    "hmmt-february": ("hmmt", None, "same"),
    "do-not-answer-adversarial": ("do-not-answer", "Adversarial", "variant-of"),
    "mind2web-sc": ("mind2web", "SC (safety)", "variant-of"),
    "babyvision-gen": ("babyvision", "Gen", "variant-of"),
    "mls-bench-lite": ("mls-bench", "Lite", "subset-of"),
    "posttrainbench-lite": ("posttrainbench", "Lite (OpenAI)", "variant-of"),
    "mle-bench-revised": ("mle-bench", "Revised (OpenAI)", "variant-of"),
    "real5-omnidocbench": ("omnidocbench", "Real5", "variant-of"),
    "exploitgym-honeypot": ("exploitgym", "honeypot", "variant-of"),
    "impossible-exploitgym": ("exploitgym", "Impossible", "variant-of"),
    "exploitbench-june-august-2026-internal-port": ("exploitbench", "Jun–Aug 2026 internal port", "variant-of"),
    "kernelbench-internal": ("kernelbench", "Internal", "variant-of"),
    "global-mmlu-lite": ("global-mmlu", "Lite", "subset-of"),
    "frontiermath-tier-4": ("frontiermath", "Tier 4", "track-of"),
    "chipbench-reference-model-generation": ("chipbench", "Reference Model Generation", "track-of"),
    "chipbench-verilog-debugging": ("chipbench", "Verilog Debugging", "track-of"),
    "chipbench-verilog-generation": ("chipbench", "Verilog Generation", "track-of"),
    "healthbench-professional": ("healthbench", "Professional", "variant-of"),
    "big-bench-hard": ("big-bench", "Hard", "variant-of"),
    "big-bench-extra-hard": ("big-bench", "Extra Hard", "variant-of"),
    "dsbench-fullstack": ("dsbench-internal", "FullStack", "track-of"),
    "dsbench-hard": ("dsbench-internal", "Hard", "track-of"),
    "vct": ("vct", None, "same"),
    "biosecurity-vct": ("vct", "Biosecurity", "variant-of"),
    "svg-bench": ("svg-bench", None, "same"),
    "time-horizon-index-ksp": ("ksp-time-horizon", None, "same"),
    "metr-time-horizons": ("metr-time-horizons", None, "same"),
    "hmmt-feb": ("hmmt", None, "same"),
    "aa-index": ("aa-intelligence-index", None, "same"),
    "aa-omniscience-index": ("aa-omniscience", "index", "variant-of"),
    "artificial-analysis-coding-agent-index": ("aa-coding-agent-index", None, "same"),
    "osworld-verified": ("osworld", "Verified", "variant-of"),
    "simpleqa-verified": ("simpleqa", "Verified", "variant-of"),
    "tau-3-banking": ("tau-bench", "τ³ Banking", "track-of"),
    "hle-full": ("hle", "Full", "track-of"),
    "harvey-lab-vals": ("harvey-lab", "Vals", "implements"),
    "harvey-s-legal-agent-benchmark": ("harvey-lab", None, "same"),
    "labbench2": ("lab-bench", "2", "version-of"),
    "frontiercode-v1-1-extended": ("frontiercode", "v1.1 Extended", "track-of"),
    "vals-finance-agent": ("finance-agent", None, "same"),
    "nl2repo": ("nl2repobench", None, "same"),
    "zerobench-main": ("zerobench", "main", "track-of"),
    "charxiv-rq": ("charxiv", "RQ", "track-of"),
    "toolathlon-verified": ("toolathlon", "Verified", "variant-of"),
    "bbeh": ("big-bench", "Extra Hard", "variant-of"),
    "bbh": ("big-bench", "Hard", "variant-of"),
    "longbench": ("longbench", None, "same"),
    "graphwalks-bfs-1mil-f1": ("graphwalks", "BFS 1M", "track-of"),
    "graphwalks-bfs-256k-f1": ("graphwalks", "BFS 256K", "track-of"),
}

CURATOR_DECISIONS = [
    "SVG-Bench is split into two families (B0420 StarVector's SVG-Bench, B0522 the "
    "MiniMax-reported SVG-Bench) with a related edge: the data does not establish "
    "they are the same benchmark (benchmarks-data §5.2).",
    "BIG-Bench Hard and Extra Hard stay merged under big-bench as tracks.",
    "AIME year editions are versions of kind 'edition', ordered by year.",
    "B0295 'ARC AI2 — Inspect' is the AI2 Reasoning Challenge, not ARC-AGI.",
    "B0127 Terminal-Bench-Science 0.1 is its own family with a related edge to Terminal-Bench.",
    "FrontierMath is one version, v2, with tracks Tier 1-3 (score row only), Tier 4 "
    "(B0455) and Open Problems (B0215); hub B0217. v3/v4 wait for a sourced check (D-17).",
    "Terminal-Bench 3.0 was formerly FrontierBench (Grok 4.6 crosswalk note).",
    "versionOrder is curated from version numbers (or years) only where every "
    "version label is a plain number; it is an order of versions, never a chronology.",
    "Family domain is the majority primary domain of its members under the app's "
    "classifier (classified.json, 2026-10-21); benchmarkGraph re-derives it when "
    "a family has no curated domain.",
]
FAMILY_LABELS = {
    "aa-intelligence-index": "AA Intelligence Index",
    "aa-media-arenas": "Artificial Analysis media arenas",
    "aa-coding-agent-index": "AA Coding Agent Index",
    "aime": "AIME",
    "big-bench": "BIG-Bench",
    "cyberseceval": "CyberSecEval",
    "designarena": "DesignArena",
    "frontiermath": "FrontierMath",
    "gdm-dangerous-capabilities": "GDM Dangerous Capabilities",
    "hle": "Humanity's Last Exam",
    "inspect-india": "Inspect India",
    "lab-bench": "LAB-Bench",
    "lmarena": "LMArena",
    "longmemeval": "LongMemEval",
    "osworld": "OSWorld",
    "public-benefits-bench": "Public Benefits Bench",
    "swe-bench": "SWE-bench",
    "tau-bench": "τ-bench",
    "terminal-bench": "Terminal-Bench",
    "webarena": "WebArena",
    "svg-bench": "SVG-Bench",
    "svg-bench-starvector": "SVG-Bench (StarVector)",
    "ai2-arc": "ARC AI2 (AI2 Reasoning Challenge)",
}
PLATFORM_SUITES = {"lmarena", "designarena", "aa-media-arenas", "inspect-india"}
RECORD_OVERRIDES = {
    "B0295": {"family": "ai2-arc", "rationale": "ARC AI2 is the AI2 Reasoning Challenge, not ARC-AGI"},
    "B0127": {"family": "terminal-bench-science", "rationale": "distinct task set from Terminal-Bench (B0127 notes)"},
    "B0420": {"family": "svg-bench-starvector", "rationale": "StarVector's SVG-Bench; not established as the MiniMax-reported SVG-Bench"},
}
CURATED_ORDER = {
    "terminal-bench": (["2.0", "2.1", "3.0", "4.0"], "curator: version numbers 2.0 < 2.1 < 3.0 < 4.0; not a release chronology"),
    "arc-agi": (["1", "2", "3"], "curator: version numbers 1 < 2 < 3; not a release chronology"),
    "osworld": (["1 / Verified", "2.0"], "curator: the OSWorld v1 line (with OSWorld-Verified) precedes OSWorld 2.0; not a release chronology"),
    "tau-bench": (["τ²", "τ³"], "curator: version numbers τ² < τ³; not a release chronology"),
}
SCORE_ONLY_FAMILIES = {"longbench": "LongBench", "graphwalks": "GraphWalks"}
FAMILY_RELATED = {
    "terminal-bench": [{"family": "terminal-bench-science", "type": "related", "rationale": "same maintainer site; distinct task set (B0127 notes)"}],
    "swe-bench": [{"family": "swe-bench-pro", "type": "related", "rationale": "SWE-bench Pro is its own benchmark (research seeds, Epoch); related by name and task, not a version"}],
    "svg-bench": [{"family": "svg-bench-starvector", "type": "related", "rationale": "same name; the data does not establish they are the same benchmark"}],
}
NUMERIC_LABEL = re.compile(r"^v?\d+(?:\.\d+)*$", re.I)


def version_number(label: str) -> tuple:
    return tuple(int(part) for part in label.lstrip("vV").split("."))


def seed_curator(draft_path: Path) -> dict:
    """curator.json from the catalog, the rule and the decisions above."""
    atlas = json.loads(ATLAS.read_text(encoding="utf-8"))
    draft = json.loads(draft_path.read_text(encoding="utf-8")) if draft_path.exists() else {"families": []}
    primary = {m["id"]: m["primaryDomain"] for f in draft["families"] for m in f["members"]}
    if len(primary) != len(atlas["benchmarks"]):
        raise BuildError(f"draft classification covers {len(primary)} of {len(atlas['benchmarks'])} records")
    aliases = {key: value[0] for key, value in SEED_ALIASES.items()}
    alias_labels = {
        key: {"label": value[1], "relation": value[2]} for key, value in SEED_ALIASES.items() if value[1]
    }
    seeds = json.loads(SEEDS.read_text(encoding="utf-8"))["records"]

    members: dict[str, list[tuple[dict, dict]]] = defaultdict(list)
    for record in atlas["benchmarks"]:
        info = derive(record["name"], aliases, alias_labels)
        override = RECORD_OVERRIDES.get(record["id"])
        if override:
            info = {**info, "family": override["family"], "label": None, "relation": "same", "coreRelation": "same"}
            if record["id"] == "B0295":
                info["relation"] = "implements"
        members[info["family"]].append((record, info))

    families = []
    for family_id in sorted(members):
        rows = members[family_id]
        domains = Counter(primary[record["id"]] for record, _ in rows)
        domain = domains.most_common(1)[0][0]
        bases = Counter(info["base"] for record, info in rows if not info["impl"]) or Counter(
            info["base"] for _, info in rows
        )
        label = FAMILY_LABELS.get(family_id) or sorted(bases.items(), key=lambda kv: (-kv[1], len(kv[0]), kv[0]))[0][0]
        family = {
            "id": family_id,
            "label": label,
            "domain": domain,
            "kind": "benchmark-family",
            "homepage": None,
            "maintainer": None,
            "hubRecord": None,
            "members": [],
            "versionOrder": None,
            "versions": [],
            "tracks": [],
            "implementations": [],
            "seedIds": [],
            "related": list(FAMILY_RELATED.get(family_id, [])),
            "unresolved": [],
            "provenance": {"structure": "curator", "orderBasis": None},
        }
        version_ids: dict[str, dict] = {}
        track_ids: dict[str, dict] = {}

        def version(label_text, kind="version"):
            if label_text not in version_ids:
                entry = {
                    "id": label_text,
                    "label": label_text,
                    "aliases": [],
                    "records": [],
                    "kind": kind,
                    "formerly": None,
                    "sourcedOnly": False,
                    "released": None,
                }
                version_ids[label_text] = entry
                family["versions"].append(entry)
            return version_ids[label_text]

        def track(label_text, relation):
            if label_text not in track_ids:
                entry = {"id": slug(label_text) or label_text, "label": label_text, "aliases": [], "records": [], "version": None, "relation": relation, "released": None}
                track_ids[label_text] = entry
                family["tracks"].append(entry)
            return track_ids[label_text]

        for record, info in sorted(rows, key=lambda pair: pair[0]["id"]):
            rid, label_text, core = record["id"], info["label"], info["coreRelation"]
            name_lower = record["name"].lower()
            if core == "hub" or name_lower.endswith(" family") or " hub" in name_lower or record["kind"] == "registry":
                family["hubRecord"] = family["hubRecord"] or rid
                if not info["impl"]:
                    continue
            if info["impl"]:
                impl = {"label": info["impl"], "records": [rid], "version": None, "track": None}
                if label_text and core in ("version-of", "edition-of"):
                    impl["version"] = version(label_text, "edition" if core == "edition-of" else "version")["id"]
                elif label_text:
                    impl["track"] = label_text
                family["implementations"].append(impl)
            elif label_text and core in ("version-of", "edition-of"):
                version(label_text, "edition" if core == "edition-of" else "version")["records"].append(rid)
            elif label_text:
                track(label_text, core if core in ("track-of", "subset-of", "variant-of") else "track-of")["records"].append(rid)
            else:
                family["members"].append(rid)

        # Implementations that name a track with no canonical record keep the
        # track label on the implementation only; no node is invented.
        if family_id == "frontiermath":
            # D-17 and benchmarks-data §5.1: one version v2 with three tracks.
            family["versions"] = [
                {"id": "v2", "label": "v2", "aliases": ["Tier 4 v2", "Tiers 1-3 v2", "Tier 1-3 v2"], "records": [], "kind": "version", "formerly": None, "sourcedOnly": False, "released": None}
            ]
            family["tracks"] = [
                {"id": "tier-1-3", "label": "Tier 1–3", "aliases": ["Tiers 1-3 v2", "Tier 1-3 (v2)"], "records": [], "version": "v2", "relation": "track-of", "released": None, "note": "score row only; no catalog record"},
                {"id": "tier-4", "label": "Tier 4", "aliases": ["Tier 4 v2"], "records": ["B0455"], "version": "v2", "relation": "track-of", "released": None},
                {"id": "open-problems", "label": "Open Problems", "aliases": [], "records": ["B0215"], "version": None, "relation": "track-of", "released": None},
            ]
            family["members"] = []
            family["hubRecord"] = "B0217"
            family["unresolved"].append("v3 and v4: not confirmed by a sourced check (D-17)")
        if family_id == "terminal-bench":
            for entry in family["versions"]:
                if entry["id"] == "3.0":
                    entry["formerly"] = "FrontierBench"
            family["unresolved"].append("Grok 4.6 'Terminal-Bench v3.0' row unlinked; version stated but catalogIds empty")
        if family_id == "aime":
            for entry in family["versions"]:
                entry["kind"] = "edition"

        labels = [entry["id"] for entry in family["versions"]]
        if family_id in CURATED_ORDER:
            order, basis = CURATED_ORDER[family_id]
            family["versionOrder"] = order
            family["provenance"]["orderBasis"] = basis
        elif len(labels) >= 2 and all(NUMERIC_LABEL.match(label_text) for label_text in labels):
            family["versionOrder"] = sorted(labels, key=version_number)
            family["provenance"]["orderBasis"] = (
                "curator: edition years" if family_id == "aime" else "curator: version numbers"
            ) + "; not a release chronology"
        family["versions"].sort(key=lambda entry: (family["versionOrder"] or []).index(entry["id"]) if family["versionOrder"] and entry["id"] in family["versionOrder"] else 999)

        has_core = family["members"] or family["versions"] and any(v["records"] for v in family["versions"]) or any(t["records"] for t in family["tracks"]) or family["hubRecord"]
        if family_id in PLATFORM_SUITES:
            family["kind"] = "platform-suite"
        elif not has_core and family["implementations"]:
            family["kind"] = "implementation-only"
        families.append(family)

    by_id = {family["id"]: family for family in families}
    for family in families:
        family["related"] = [edge for edge in family["related"] if edge["family"] in by_id]

    # Research seeds whose family_id names a curated family, or whose name the
    # rule resolves to one.
    for seed in seeds:
        target = seed.get("family_id") if seed.get("family_id") in by_id else None
        if target is None:
            guess = derive(seed.get("name") or "", aliases, alias_labels)["family"]
            target = guess if guess in by_id else None
        if target:
            by_id[target]["seedIds"].append(seed["id"])
    for family in families:
        family["seedIds"] = sorted(set(family["seedIds"]))

    return {
        "schemaVersion": 1,
        "ontologyVersion": "1.0.0",
        "curatedOn": "2026-10-22",
        "decisions": CURATOR_DECISIONS,
        "families": families,
        "aliases": dict(sorted(aliases.items())),
        "aliasLabels": dict(sorted(alias_labels.items())),
        "scoreOnlyFamilies": SCORE_ONLY_FAMILIES,
        "records": {rid: RECORD_OVERRIDES[rid] for rid in sorted(RECORD_OVERRIDES)},
    }


# --------------------------------------------------------------------- merging

ORDER_URL = re.compile(r"https?://")


def version_key(label) -> str:
    """NFKC, lowercase, no leading v, collapsed spaces, no trailing .0 past major.minor."""
    if not isinstance(label, str):
        return ""
    text = unicodedata.normalize("NFKC", label).lower().strip()
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"^v(?=\d)", "", text)
    text = re.sub(r"^(\d+\.\d+)(?:\.0)+$", r"\1", text)
    return text


CHECK_RANK = {"confirmed": 0, "unverified": 1, "rejected": 3, "undated": 4}


# History dateStatus (the dates pass's four words) for records imported
# before the importer wrote one: read back from the D-21 check.
STATUS_OF_CHECK = {"confirmed": "confirmed", "unverified": "single-source", "rejected": "disputed", "undated": "undated"}


def released_of(version: dict) -> dict | None:
    """The date fields families.json keeps; the full record stays in history.

    ``dateStatus`` is the dates pass's word (confirmed / single-source /
    disputed); ``check`` is its D-21 reading the graph draws by. A
    month-only agreement keeps its day candidates as dates; a dispute keeps
    every candidate date with its source.
    """
    if version["check"] == "undated" or not version.get("date"):
        return None
    status = version.get("dateStatus") or STATUS_OF_CHECK[version["check"]]
    verification = version.get("verification") or {}
    # Every other URL the date rests on (the checker's second source first);
    # the verifier's word is dateStatus, so no verification object repeats it.
    sources = [
        url
        for url in [verification.get("url"), *(version.get("sourceUrls") or [])]
        if isinstance(url, str) and url.startswith("http") and url != version.get("sourceUrl")
    ]
    return {
        "date": version["date"],
        "precision": version["precision"],
        "dateKind": version["dateKind"],
        "check": version["check"],
        "dateStatus": status,
        # "source" is the default the reader assumes; only a verifier-found
        # date says so.
        "dateBasis": version.get("dateBasis") if version.get("dateBasis") != "source" else None,
        "sourceUrl": version.get("sourceUrl"),
        "sources": list(dict.fromkeys(sources)),
        "evidence": short(version.get("evidence"), EVIDENCE_SHORT),
        "dayCandidates": [row["date"] for row in version.get("dayCandidates") or []],
        "candidates": [
            {"date": row["date"], "precision": row["precision"], "sourceUrl": row.get("sourceUrl")}
            for row in version.get("candidates") or []
        ],
    }


# Evidence in families.json is the dossier's one-line quote on family,
# version and track dates (a port's date carries none); the full,
# 300-character evidence stays in data/history/benchmark-families.json.
# Both keep families.json inside its 180 kB budget.
EVIDENCE_SHORT = 100


def short(text, limit: int = 180):
    """Evidence for the graph's dossier, verbatim and at most ``limit`` characters."""
    if not isinstance(text, str) or len(text) <= limit:
        return text
    cut = text[: limit - 1]
    space = cut.rfind(" ")
    return (cut[:space] if space > limit // 2 else cut).rstrip(" ,;:") + "…"


def pick_released(candidates: list[dict]):
    """The best checked date among history records naming one node."""
    dated = [c for c in candidates if c and c["check"] in ("confirmed", "unverified")]
    rejected = [c for c in candidates if c and c["check"] == "rejected"]
    if not dated:
        return (rejected[0] if rejected else None), []
    dated.sort(key=lambda c: (CHECK_RANK[c["check"]], c.get("dateBasis") != "source", c["date"], c.get("batch") or ""))
    best = dated[0]
    rivals = [c for c in dated if CHECK_RANK[c["check"]] == CHECK_RANK[best["check"]] and c["date"] != best["date"]]
    if rivals and best["check"] == "confirmed":
        # Two confirmed records disagree: neither is drawn, and the node reads
        # disputed with every candidate date.
        return {
            **best,
            "check": "rejected",
            "dateStatus": "disputed",
            "alternatives": [{"date": c["date"], "sourceUrl": c["sourceUrl"]} for c in rivals],
            "candidates": [{"date": c["date"], "precision": c["precision"], "sourceUrl": c["sourceUrl"]} for c in [best, *rivals]],
        }, []
    return best, [{"date": c["date"], "sourceUrl": c["sourceUrl"], "check": c["check"]} for c in rivals]


def build(curator: dict, history: dict, atlas: dict, reviews: dict) -> tuple[dict, dict]:
    families = json.loads(json.dumps(curator["families"]))  # deep copy
    by_id = {family["id"]: family for family in families}
    aliases = curator.get("aliases", {})
    alias_labels = curator.get("aliasLabels", {})
    seed_owner = {seed: family["id"] for family in families for seed in family.get("seedIds", [])}
    unresolved_top: list[str] = []

    # Which family and node holds each record, from the curator.
    record_home: dict[str, tuple[str, str, str | None]] = {}

    def place(record_id: str, family_id: str, node: str, node_id: str | None):
        if record_id in record_home and record_home[record_id][0] != family_id:
            raise BuildError(f"record {record_id} is in two families: {record_home[record_id][0]} and {family_id}")
        record_home.setdefault(record_id, (family_id, node, node_id))

    for family in families:
        for rid in family.get("members", []):
            place(rid, family["id"], "family", None)
        if family.get("hubRecord"):
            place(family["hubRecord"], family["id"], "family", None)
        for version in family["versions"]:
            for rid in version["records"]:
                place(rid, family["id"], "version", version["id"])
        for track in family["tracks"]:
            for rid in track["records"]:
                place(rid, family["id"], "track", track["id"])
        for impl in family["implementations"]:
            for rid in impl["records"]:
                place(rid, family["id"], "implementation", impl.get("version"))
    for rid, override in curator.get("records", {}).items():
        if rid in record_home and record_home[rid][0] != override["family"]:
            raise BuildError(f"record {rid} override names {override['family']} but the curator places it in {record_home[rid][0]}")

    # Catalog records the curator does not list yet are placed by the rule.
    for record in atlas["benchmarks"]:
        if record["id"] in record_home:
            continue
        info = derive(record["name"], aliases, alias_labels)
        family_id = curator.get("records", {}).get(record["id"], {}).get("family") or info["family"]
        if family_id not in by_id:
            by_id[family_id] = {
                "id": family_id, "label": info["base"], "domain": None, "kind": "benchmark-family",
                "homepage": None, "maintainer": None, "hubRecord": None, "members": [], "versionOrder": None,
                "versions": [], "tracks": [], "implementations": [], "seedIds": [], "related": [], "unresolved": [],
                "provenance": {"structure": "rule", "orderBasis": None},
            }
            families.append(by_id[family_id])
        by_id[family_id]["members"].append(record["id"])
        place(record["id"], family_id, "family", None)

    # Epoch reviews name versions through catalog mappings.
    for mapping in reviews.get("catalogMappings", []):
        home = record_home.get(mapping["benchmarkId"])
        if not home or not mapping.get("appliesToRecord"):
            continue
        family = by_id[home[0]]
        if home[1] == "version":
            for version in family["versions"]:
                if version["id"] == home[2]:
                    version.setdefault("reviewIds", [])
                    if mapping["reviewId"] not in version["reviewIds"]:
                        version["reviewIds"].append(mapping["reviewId"])

    # History: dates and confirmed-to-exist versions.
    candidates: dict[tuple, list[dict]] = defaultdict(list)
    history_families = history.get("families", [])
    for batch_family in history_families:
        target = None
        for key in (slug(batch_family["familyId"]), slug(batch_family["label"] or "")):
            if key in by_id:
                target = key
            elif key in aliases and aliases[key] in by_id:
                target = aliases[key]
            elif key in seed_owner:
                target = seed_owner[key]
            if target:
                break
        if target is None:
            # The batch may still place its records; use the records' family.
            homes = {record_home[rid][0] for v in batch_family["versions"] for rid in v["catalogIds"] if rid in record_home}
            homes |= {record_home[rid][0] for rid in batch_family.get("catalogIds", []) if rid in record_home}
            if len(homes) == 1:
                target = homes.pop()
        if target is None:
            confirmed = [v for v in batch_family["versions"] if v["existence"] == "confirmed" and v.get("sourceUrl")]
            if not confirmed:
                unresolved_top.append(f"{batch_family['label']} ({batch_family['batch']}): no matching family")
                continue
            target = slug(batch_family["familyId"])
            by_id[target] = {
                "id": target, "label": batch_family["label"], "domain": batch_family.get("domain"), "kind": "history-only",
                "homepage": batch_family.get("homepage"), "maintainer": batch_family.get("maintainer"), "hubRecord": None,
                "members": [], "versionOrder": None, "versions": [], "tracks": [], "implementations": [], "seedIds": [],
                "related": [], "unresolved": [],
                "provenance": {"structure": f"batch:{batch_family['batch']}", "orderBasis": None},
            }
            families.append(by_id[target])
        family = by_id[target]
        if not family.get("homepage") and isinstance(batch_family.get("homepage"), str) and batch_family["homepage"].startswith("http"):
            family["homepage"] = batch_family["homepage"]
        if not family.get("maintainer") and isinstance(batch_family.get("maintainer"), str):
            family["maintainer"] = short(batch_family["maintainer"], 120)

        version_index = {}
        for version in family["versions"]:
            for label_text in [version["id"], version["label"], *version.get("aliases", [])]:
                version_index.setdefault(version_key(label_text), version["id"])
        track_index = {}
        for track in family["tracks"]:
            for label_text in [track["id"], track["label"], *track.get("aliases", [])]:
                track_index.setdefault(version_key(label_text), track["id"])

        for batch_version in batch_family["versions"]:
            released = released_of({**batch_version, "batch": batch_family["batch"]})
            ids = [rid for rid in batch_version["catalogIds"] if rid in record_home]
            homes = {record_home[rid] for rid in ids if record_home[rid][0] == family["id"]}
            moved = [rid for rid in ids if record_home[rid][0] != family["id"]]
            if moved:
                family["unresolved"].append(
                    f"History places {', '.join(moved)} in {family['label']}; the curator keeps them elsewhere"
                )
            node = None
            if homes:
                kinds = {home[1] for home in homes}
                if "version" in kinds:
                    node = ("version", next(h[2] for h in homes if h[1] == "version"))
                elif "track" in kinds:
                    node = ("track", next(h[2] for h in homes if h[1] == "track"))
                elif "family" in kinds:
                    node = ("family", None)
                elif "implementation" in kinds:
                    port = next(rid for rid in ids if record_home[rid][1] == "implementation")
                    implemented = record_home[port][2]
                    if batch_version["relation"] in ("version-of", "edition-of") and implemented:
                        # The record is a port, but the history row dates the
                        # version it implements (CyberSecEval 4 via its port).
                        node = ("version", implemented)
                    else:
                        # A port's date is the port's, never the benchmark's.
                        node = ("implementation", port)
            else:
                for label_text in (batch_version.get("label"), batch_version.get("fullLabel")):
                    key = version_key(label_text)
                    if key in version_index:
                        node = ("version", version_index[key])
                        break
                    if key in track_index:
                        node = ("track", track_index[key])
                        break
            if node is None:
                if batch_version["relation"] in ("version-of", "edition-of", "dated-release-of") and not ids:
                    if batch_version["existence"] == "confirmed" and batch_version.get("sourceUrl"):
                        label_text = batch_version["label"]
                        entry = {
                            "id": label_text, "label": label_text, "aliases": [], "records": [],
                            "kind": "edition" if batch_version["relation"] == "edition-of" else "version",
                            "formerly": None, "sourcedOnly": True, "released": None,
                            "existence": {"check": "confirmed", "sourceUrl": batch_version.get("verification", {}).get("url") or batch_version.get("sourceUrl"), "batch": batch_family["batch"]},
                        }
                        family["versions"].append(entry)
                        version_index[version_key(label_text)] = label_text
                        family["provenance"]["structure"] = family["provenance"].get("structure") or f"batch:{batch_family['batch']}"
                        node = ("version", label_text)
                    else:
                        note = f"Unverified version: {batch_version['label']}"
                        if note not in family["unresolved"]:
                            family["unresolved"].append(note)
                        # Not drawn (its existence is not confirmed), but the
                        # family keeps the version and its date as sourced.
                        family.setdefault("unplacedVersions", []).append(
                            {
                                "label": batch_version["label"],
                                "existence": batch_version["existence"],
                                "released": {k: v for k, v in released.items() if k != "evidence"} if released else None,
                            }
                        )
                        continue
                else:
                    continue
            candidates[(family["id"], *node)].append(released)

    for (family_id, node_kind, node_id), found in sorted(candidates.items(), key=lambda kv: str(kv[0])):
        family = by_id[family_id]
        best, alternates = pick_released(found)
        if best is None:
            continue
        if node_kind == "version":
            holder = next(v for v in family["versions"] if v["id"] == node_id)
        elif node_kind == "track":
            holder = next(t for t in family["tracks"] if t["id"] == node_id)
        elif node_kind == "family":
            holder = family
        else:
            holder = next(i for i in family["implementations"] if node_id in i["records"])
            best = {k: v for k, v in best.items() if k != "evidence"}
        if holder.get("released") is not None:
            # A curated date is never overwritten; history that disagrees
            # turns it into "sources disagree", with both listed.
            if holder["released"]["date"] != best["date"]:
                holder["released"] = {
                    **holder["released"],
                    "check": "rejected",
                    "dateStatus": "disputed",
                    "alternatives": [{"date": best["date"], "sourceUrl": best["sourceUrl"]}],
                }
            continue
        holder["released"] = best
        if alternates:
            holder["released"] = {**best, "alternatives": alternates}

    # Order: curated, or a batch order citing a URL when every version matches.
    for family in families:
        if family.get("versionOrder"):
            missing = [v["id"] for v in family["versions"] if v["id"] not in family["versionOrder"]]
            family["versionOrder"] = [vid for vid in family["versionOrder"] if any(v["id"] == vid for v in family["versions"])] or None
            if missing and family["versionOrder"]:
                family["unresolved"].append("Order not established for: " + ", ".join(missing))
        family["versions"].sort(
            key=lambda v: (
                family["versionOrder"].index(v["id"]) if family.get("versionOrder") and v["id"] in family["versionOrder"] else 10_000,
                v["label"],
            )
        )
        for edge in family.get("related", []):
            if edge["family"] == family["id"]:
                raise BuildError(f"family {family['id']} is related to itself")

    families.sort(key=lambda f: f["id"])
    ordered_families = []
    for family in families:
        row = compact({key: family[key] for key in FAMILY_KEYS if key in family})
        # Defaults the reader fills in: kind "benchmark-family", version
        # kind "version", no versions.
        if row.get("kind") == "benchmark-family":
            row.pop("kind")
        if not row.get("versions"):
            row.pop("versions", None)
        for version in row.get("versions", []):
            if version.get("kind") == "version":
                version.pop("kind")
        provenance = {k: v for k, v in row.get("provenance", {}).items() if v is not None}
        # "curator" is the default structure; only an order basis or a
        # batch-built structure is worth carrying.
        if provenance.get("structure") == "curator":
            provenance.pop("structure")
        if provenance:
            row["provenance"] = provenance
        else:
            row.pop("provenance", None)
        ordered_families.append(row)
    record_families = {
        rid: [home[0], by_id[home[0]]["label"]] for rid, home in sorted(record_home.items())
    }
    return ordered_families, record_families, unresolved_top


# Keys whose empty value (null, false, []) is the default the TS reader
# fills in; leaving them out keeps families.json inside its 180 kB budget.
OPTIONAL_EMPTY = {
    "homepage", "maintainer", "hubRecord", "members", "versionOrder", "tracks",
    "implementations", "seedIds", "related", "unresolved", "released", "aliases",
    "formerly", "sourcedOnly", "version", "track", "reviewIds", "orderBasis",
    "alternatives", "dateBasis", "evidence", "verification", "note", "existence",
    "sources", "dayCandidates", "candidates", "unplacedVersions",
}


def compact(value):
    if isinstance(value, dict):
        return {
            key: compact(item)
            for key, item in value.items()
            if not (key in OPTIONAL_EMPTY and item in (None, False, [], {}))
        }
    if isinstance(value, list):
        return [compact(item) for item in value]
    return value


FAMILY_KEYS = (
    "id", "label", "domain", "kind", "homepage", "maintainer", "hubRecord", "members",
    "versionOrder", "versions", "tracks", "implementations", "seedIds", "related",
    "unresolved", "unplacedVersions", "released", "provenance",
)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def dump_compact(document: dict, list_keys: tuple[str, ...]) -> bytes:
    """Readable top level, one compact line per list entry: small and diffable."""
    lines = ["{"]
    keys = list(document)
    for position, key in enumerate(keys):
        value = document[key]
        comma = "," if position < len(keys) - 1 else ""
        if key in list_keys and isinstance(value, list):
            lines.append(f"  {json.dumps(key)}: [")
            for index, item in enumerate(value):
                tail = "," if index < len(value) - 1 else ""
                lines.append("    " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + tail)
            lines.append(f"  ]{comma}")
        elif key in list_keys and isinstance(value, dict):
            lines.append(f"  {json.dumps(key)}: {{")
            items = list(value.items())
            for index, (item_key, item) in enumerate(items):
                tail = "," if index < len(items) - 1 else ""
                lines.append(f"    {json.dumps(item_key, ensure_ascii=False)}:" + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + tail)
            lines.append(f"  }}{comma}")
        else:
            lines.append(f"  {json.dumps(key)}: " + json.dumps(value, ensure_ascii=False, separators=(",", ":")) + comma)
    lines.append("}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def newest_date(*values) -> str | None:
    dates = [value[:10] for value in values if isinstance(value, str) and re.match(r"\d{4}-\d{2}-\d{2}", value)]
    return max(dates) if dates else None


def generate(paths: dict[str, Path] | None = None) -> dict[Path, bytes]:
    paths = paths or {"curator": CURATOR, "history": HISTORY, "atlas": ATLAS, "seeds": SEEDS, "reviews": REVIEWS}
    curator = json.loads(paths["curator"].read_text(encoding="utf-8"))
    history = (
        json.loads(paths["history"].read_text(encoding="utf-8"))
        if paths["history"].exists()
        else {"importedAt": None, "families": []}
    )
    atlas = json.loads(paths["atlas"].read_text(encoding="utf-8"))
    reviews = json.loads(paths["reviews"].read_text(encoding="utf-8"))
    seeds = json.loads(paths["seeds"].read_text(encoding="utf-8"))
    families, record_families, unresolved = build(curator, history, atlas, reviews)

    catalog_ids = {record["id"] for record in atlas["benchmarks"]}
    missing = sorted(catalog_ids - set(record_families))
    if missing:
        raise BuildError(f"catalog records without a family: {', '.join(missing[:10])}")
    for family in families:
        for version in family.get("versions", []):
            evidence = (
                version["records"]
                or version.get("sourcedOnly")
                or any(impl.get("version") == version["id"] for impl in family.get("implementations", []))
                or any(track.get("version") == version["id"] for track in family.get("tracks", []))
                or version.get("reviewIds")
            )
            if not evidence:
                raise BuildError(f"version {family['id']}@{version['id']} has no record, port, track or review")
            if version.get("sourcedOnly") and (version.get("existence") or {}).get("check") != "confirmed":
                raise BuildError(f"version {family['id']}@{version['id']} was added without a confirmed sourced check")

    inputs = []
    for key in ("history", "curator", "atlas", "seeds", "reviews"):
        if paths[key].exists():
            inputs.append({"file": paths[key].relative_to(ROOT).as_posix() if paths[key].is_relative_to(ROOT) else paths[key].name, "sha256": sha256(paths[key])})
    built_at = newest_date(
        history.get("importedAt"),
        curator.get("curatedOn"),
        reviews.get("checkedAt"),
        seeds.get("research_as_of"),
        *(record.get("checked_on") for record in atlas["benchmarks"][:1]),
    )
    document = {
        "schemaVersion": 1,
        "ontologyVersion": curator.get("ontologyVersion", "1.0.0"),
        "builtAt": built_at,
        "historyImportedAt": history.get("importedAt"),
        "inputs": inputs,
        "families": families,
        # The alias table resolves score rows and new catalog names to a
        # family in benchmarkGraph.ts; alias labels stay in curator.json.
        "aliases": curator.get("aliases", {}),
        "scoreOnlyFamilies": curator.get("scoreOnlyFamilies", {}),
        "records": curator.get("records", {}),
        "unresolved": unresolved,
    }
    return {
        OUT: dump_compact(document, ("inputs", "families", "unresolved")),
        RECORD_OUT: (json.dumps(record_families, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--seed-curator", action="store_true")
    parser.add_argument("--draft", type=Path, default=DEFAULT_DRAFT)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)
    try:
        if args.seed_curator:
            if CURATOR.exists() and not args.force:
                print("build-benchmark-families: curator.json exists; it is curated by hand now (use --force to reseed)", file=sys.stderr)
                return 1
            write_atomic(CURATOR, (json.dumps(seed_curator(args.draft), indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
            print(f"build-benchmark-families: seeded {CURATOR.relative_to(ROOT)}")
            return 0
        outputs = generate()
    except BuildError as error:
        print(f"build-benchmark-families: {error}", file=sys.stderr)
        return 1
    if args.write:
        for path, content in outputs.items():
            write_atomic(path, content)
        print("build-benchmark-families: wrote " + ", ".join(p.relative_to(ROOT).as_posix() for p in outputs))
        return 0
    stale = [path.relative_to(ROOT).as_posix() for path, content in outputs.items() if not path.exists() or path.read_bytes() != content]
    if stale:
        print(f"build-benchmark-families --check: out of date: {', '.join(stale)}", file=sys.stderr)
        return 1
    print("build-benchmark-families --check: clean")
    return 0


if __name__ == "__main__":
    sys.exit(main())
