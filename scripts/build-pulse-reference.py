#!/usr/bin/env python3
"""Rebuild the original Pulse experience with the project's reviewed evidence.

The reference is a byte-for-byte baseline. The integrated copy changes only its
embedded data, factual count labels, and the explicitly owned integration hooks.
No network access, release inference, name matching, or price conversion occurs.
"""

import argparse
from copy import deepcopy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "research/reference/UniBench-Frontier-Pulse.html"
OUTPUT = ROOT / "public/continuum"
HOOKS = ROOT / "scripts/pulse-session-hooks.py"
REFERENCE_SHA256 = "0a3b292a4a0e71f414fd00184b3523a7fed3be0430686433262b7e8215ae4a4d"
DATA_KEYS = ("sources", "models", "benchmarks", "observations")


def digest(value):
    return hashlib.sha256(value).hexdigest()


def embedded_json(html, identity):
    pattern = re.compile(
        r'(<script type="application/json" id="' + re.escape(identity) + r'">)(.*?)(</script>)',
        re.DOTALL,
    )
    matches = list(pattern.finditer(html))
    if len(matches) != 1:
        raise ValueError(f"Expected one embedded {identity} block")
    return json.loads(matches[0].group(2))


def serialize(value):
    # JSON lives in a script raw-text element: literal '<' could terminate it.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).replace("<", "\\u003c")


def replace_json(html, identity, value):
    pattern = re.compile(
        r'(<script type="application/json" id="' + re.escape(identity) + r'">)(.*?)(</script>)',
        re.DOTALL,
    )
    result, count = pattern.subn(lambda m: m.group(1) + serialize(value) + m.group(3), html)
    if count != 1:
        raise ValueError(f"Expected one embedded {identity} block")
    return result


def replace_once(html, old, new):
    if html.count(old) != 1:
        raise ValueError(f"Reference anchor changed: {old[:100]}")
    return html.replace(old, new, 1)


def numeric(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def merge_datasets(datasets):
    """Mirror modelScores.ts merge contracts while retaining original row fields."""
    tables = {key: {} for key in DATA_KEYS}
    for dataset in datasets:
        for key in DATA_KEYS:
            if not isinstance(dataset.get(key), list):
                raise ValueError(f"Invalid score collection: {key}")
            for row in dataset[key]:
                identity = row.get("id")
                if not isinstance(identity, str) or not identity:
                    raise ValueError(f"Invalid {key} identity")
                old = tables[key].get(identity)
                if key == "observations" and old is not None:
                    raise ValueError(f"Duplicate score observation: {identity}")
                if old:
                    fields = {
                        "sources": ("url", "publishedAt"),
                        "models": ("name", "provider"),
                        "benchmarks": ("name", "unit", "domain", "direction"),
                    }[key]
                    if any(old.get(field) != row.get(field) for field in fields):
                        raise ValueError(f"{key} identity conflict: {identity}")
                    if key == "models" and old.get("releasedAt") and row.get("releasedAt") and old["releasedAt"] != row["releasedAt"]:
                        raise ValueError(f"Model release date conflict: {identity}")
                merged = {**(old or {}), **deepcopy(row)}
                if key == "models":
                    merged["releasedAt"] = row.get("releasedAt") or (old or {}).get("releasedAt")
                if key == "benchmarks":
                    merged["catalogIds"] = list(dict.fromkeys([*(old or {}).get("catalogIds", []), *row.get("catalogIds", [])]))
                tables[key][identity] = merged
    for row in tables["observations"].values():
        for field, collection in (("modelId", "models"), ("sourceId", "sources"), ("benchmarkId", "benchmarks")):
            if row.get(field) not in tables[collection]:
                raise ValueError(f"Unresolved observation {field}: {row['id']}")
        if row.get("value") is not None and not numeric(row["value"]):
            raise ValueError(f"Invalid observation value: {row['id']}")
    return {key: list(table.values()) for key, table in tables.items()}


def integrated_snapshot(original, current, inputs):
    result = deepcopy(original)
    for key in DATA_KEYS:
        rows = {row["id"]: row for row in current[key]}
        originals = {row["id"]: row for row in original[key]}
        for identity, old in originals.items():
            if identity not in rows:
                raise ValueError(f"Original {key} identity is missing: {identity}")
            if key == "observations" and rows[identity] != old:
                raise ValueError(f"Original observation changed: {identity}")
            if key == "sources" and any(rows[identity].get(field) != old.get(field) for field in ("url", "publishedAt", "sha256")):
                raise ValueError(f"Original source provenance changed: {identity}")
        # Preserve the cinematic original order, appending genuinely new IDs.
        result[key] = [
            deepcopy(old) if key == "observations" else {**deepcopy(old), **deepcopy(rows[identity])}
            for identity, old in originals.items()
        ] + [deepcopy(row) for row in current[key] if row["id"] not in originals]
    n = sum(numeric(row["value"]) for row in result["observations"])
    result["manifest"] = {
        **deepcopy(original["manifest"]),
        "status": "Original Pulse observations preserved, with separately captured project evidence appended. Source-reported scores; not independent reruns or a live score feed.",
        "numeric": n,
        "nonnumeric": len(result["observations"]) - n,
        "originalSnapshot": deepcopy(original["manifest"]),
        "integration": {
            "schema": "unibench.pulse-integration.v1",
            "referenceSha256": REFERENCE_SHA256,
            "originalObservationCount": len(original["observations"]),
            "addedObservationCount": len(result["observations"]) - len(original["observations"]),
            "inputFiles": inputs,
            "notice": "Build dates are not source verification dates. Each release, report and price retains its own recorded verification date.",
        },
    }
    return result


def plain_name(name):
    """The same key src/lib/publicModels.ts compares by."""
    return re.sub(r"[^a-z0-9]+", "", re.sub(r"\([^)]*\)", "", re.sub(r"^[^/]*/", "", name.lower())))


def without_held_names(models, order, held):
    """Every number stays in the record, so the counts stay whole. A model its
    maker has not opened to the public goes without its name, lettered in the
    order the site reads the reports (src/lib/modelScores.ts)."""
    closed = {plain_name(name) for row in held["held"] for name in (row["name"], *row["ids"])}
    names, letters = {}, {}
    for model in order:
        if plain_name(model["id"]) not in closed and plain_name(model["name"]) not in closed:
            continue
        nth = letters.get(model["provider"], 0)
        letters[model["provider"]] = nth + 1
        names[model["id"]] = f"Not public yet ({model['provider']} {chr(65 + nth)})"
    return [{**model, "name": names[model["id"]]} if model["id"] in names else model for model in models], set(names)


def adapted_registry(releases, prices, snapshot, live_registry, held_ids=frozenset()):
    known_models = {model["id"] for model in snapshot["models"]}
    by_price = {model["modelId"]: model for model in prices["models"]}
    models, seen = [], set()
    for entry in releases["models"]:
        if entry["id"] in seen:
            raise ValueError(f"Duplicate release identity: {entry['id']}")
        seen.add(entry["id"])
        if entry["id"] in held_ids:
            continue
        identities = entry["scoreModelIds"]
        if not isinstance(identities, list) or any(identity not in known_models for identity in identities):
            raise ValueError(f"Unresolved release configuration: {entry['id']}")
        price = deepcopy(by_price.get(entry["id"]))
        fixed_sources = [source for source in live_registry["sources"]
                         if source.get("kind") == "release" and source.get("url") == entry["sourceUrl"]]
        fixed_sources.sort(key=lambda source: (entry["id"] not in source.get("relatedIds", []), source["id"]))
        verified_usd = bool(price and price.get("priceStatus") == "verified" and price.get("currency") == "USD" and price.get("unit") == "per 1M tokens" and not price.get("stale"))
        models.append({
            **deepcopy(entry),
            "releaseDate": entry.get("releasedAt") or "",
            "modelId": entry["id"],
            "contextTokens": None,
            "maxOutputTokens": None,
            "inputUSDPerMTok": price.get("input") if verified_usd and numeric(price.get("input")) else None,
            "outputUSDPerMTok": price.get("output") if verified_usd and numeric(price.get("output")) else None,
            "modalities": [],
            "capabilities": [],
            "sourceLabel": entry["sourceTitle"],
            "liveSourceId": fixed_sources[0]["id"] if fixed_sources else None,
            "pricing": price,
            "pricingSourceUrl": price.get("sourceUrl") if price else None,
            "pricingVerifiedAt": price.get("verifiedAt") if price else None,
            "pricingConditions": price.get("conditions") if price else None,
            "pricingTiers": price.get("tiers", []) if price else [],
            "specificationNotice": "Context and output limits are not recorded in the current reviewed release ledger. Unknown does not mean unsupported.",
        })
    return {
        "schema": "unibench.frontier-registry.v1",
        "asOf": releases["verifiedAt"][:10],
        "verifiedAt": releases["verifiedAt"],
        "purpose": releases["scope"],
        "pricingVerifiedAt": prices["verifiedAt"],
        "models": models,
    }


def factual_labels(html, snapshot):
    reports, configs, cells = (len(snapshot[key]) for key in ("sources", "models", "observations"))
    numeric_count = snapshot["manifest"]["numeric"]
    missing_count = snapshot["manifest"]["nonnumeric"]
    replacements = (
        ("grid-template-columns:repeat(17,1fr)", f"grid-template-columns:repeat({reports},1fr)"),
        ("Numeric 1,485 / Nonnumeric 327 / Total original cells 1,812", f"Numeric {numeric_count:,} / Nonnumeric {missing_count:,} / Total original cells {cells:,}"),
        ("<b>17</b><span>SOURCE REPORTS</span>", f"<b>{reports}</b><span>SOURCE REPORTS</span>"),
        ("<b>60</b><span>CONFIGURATIONS</span>", f"<b>{configs}</b><span>CONFIGURATIONS</span>"),
        ("<b>1,812</b><span>ORIGINAL OBSERVATIONS</span>", f"<b>{cells:,}</b><span>ORIGINAL OBSERVATIONS</span>"),
        ("Seventeen captured reports.", f"{reports} captured reports."),
        ("Explore all 17 reports", f"Explore all {reports} reports"),
        ("Seventeen reports. Many contexts.", f"{reports} reports. Many contexts."),
        ("Seventeen sources.", f"{reports} sources."),
        ("<strong>1,485</strong><span>NUMERIC OBSERVATIONS", f"<strong>{numeric_count:,}</strong><span>NUMERIC OBSERVATIONS"),
        ("<strong>327</strong><span>ORIGINAL NONNUMERIC CELLS", f"<strong>{missing_count:,}</strong><span>ORIGINAL NONNUMERIC CELLS"),
    )
    for old, new in replacements:
        html = replace_once(html, old, new)
    return html


def build_payload(*, apply_hooks=True):
    original_bytes = REFERENCE.read_bytes()
    if digest(original_bytes) != REFERENCE_SHA256:
        raise ValueError("Pulse reference bytes changed; inspect the new reference before regenerating")
    html = original_bytes.decode("utf-8")
    original = embedded_json(html, "snapshot-data")
    paths = sorted((ROOT / "data/scores").glob("*.json"))
    metadata_paths = [ROOT / "data/frontier/registry.json", ROOT / "data/pricing/models.json", ROOT / "data/live/source-registry.json", ROOT / "data/availability/held.json"]
    inputs = [{"path": str(path.relative_to(ROOT)), "sha256": digest(path.read_bytes())} for path in [*paths, *metadata_paths]]
    current = merge_datasets([json.loads(path.read_text()) for path in paths])
    snapshot = integrated_snapshot(original, current, inputs)
    # The reference still files this company's mark under its name of the summer.
    marks = snapshot["providerMarks"]
    del marks["SpaceXAI"]
    marks["SpaceXSI"] = (ROOT / "public/company-marks/spacexsi.svg").read_text()
    held = json.loads((ROOT / "data/availability/held.json").read_text())
    snapshot["models"], held_ids = without_held_names(snapshot["models"], current["models"], held)
    releases = json.loads((ROOT / "data/frontier/registry.json").read_text())
    pricing = json.loads((ROOT / "data/pricing/models.json").read_text())
    live_registry = json.loads((ROOT / "data/live/source-registry.json").read_text())
    registry = adapted_registry(releases, pricing, snapshot, live_registry, held_ids)
    html = replace_json(html, "snapshot-data", snapshot)
    html = replace_json(html, "frontier-data", registry)
    html = factual_labels(html, snapshot)
    html = replace_once(html, '<span>FRONTIER</span><b>08</b><small>VERIFIED RELEASES</small>',
                        f'<span>FRONTIER</span><b>{len(registry["models"]):02d}</b><small>VERIFIED RELEASES</small>')
    snapshot_hash = digest(serialize(snapshot).encode())
    html, count = re.subn(r'data-snapshot-hash="[a-f0-9]{64}"', f'data-snapshot-hash="{snapshot_hash}"', html)
    if count != 1:
        raise ValueError("Expected one reference snapshot hash")
    hooks_applied = bool(apply_hooks and HOOKS.is_file())
    if hooks_applied:
        spec = importlib.util.spec_from_file_location("pulse_session_hooks", HOOKS)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        html = module.transform(html)
        if not isinstance(html, str):
            raise ValueError("Pulse session transform must return HTML text")
    html = replace_once(html, "</head>", '<link rel="stylesheet" href="/continuum/integration.css">\n</head>')
    html = replace_once(html, "</body>", '<script defer src="/continuum/integration.js"></script>\n</body>')
    summary = {
        "referenceSha256": REFERENCE_SHA256,
        "snapshotSha256": snapshot_hash,
        "sources": len(snapshot["sources"]),
        "configurations": len(snapshot["models"]),
        "evaluations": len(snapshot["benchmarks"]),
        "observations": len(snapshot["observations"]),
        "originalObservationsPreserved": len(original["observations"]),
        "numeric": snapshot["manifest"]["numeric"],
        "nonnumeric": snapshot["manifest"]["nonnumeric"],
        "releases": len(registry["models"]),
        "releaseMetadataVerifiedAt": registry["verifiedAt"],
        "sessionHooksApplied": hooks_applied,
    }
    return {"reference.html": original_bytes, "pulse.html": html.encode()}, summary


def main(argv=None, *, output_dir=OUTPUT):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--check", action="store_true", help="Verify generated bytes without writing")
    args = parser.parse_args(argv)
    try:
        files, summary = build_payload()
        for name, content in files.items():
            target = output_dir / name
            if args.check:
                if not target.is_file():
                    raise ValueError(f"Pulse artifact is missing: {target}")
                if target.read_bytes() != content:
                    raise ValueError(f"Pulse artifact differs from deterministic reconstruction: {target}")
            else:
                output_dir.mkdir(parents=True, exist_ok=True)
                if not target.is_file() or target.read_bytes() != content:
                    temporary = target.with_suffix(".html.tmp")
                    temporary.write_bytes(content)
                    temporary.replace(target)
        print(json.dumps({"mode": "checked" if args.check else "built", **summary}, indent=2))
        return 0
    except (ValueError, OSError, KeyError, TypeError) as error:
        print(f"Pulse generation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
