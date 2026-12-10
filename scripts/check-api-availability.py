#!/usr/bin/env python3
"""Keep data/availability/* in step with the providers' own API docs (SPEC §6, §7.4).

    --seed     build sources, identities and the first rows from the sourced history (run once)
    --run      fetch every enabled source, apply the two-observation rule and write the data
    --check    the invariants CI asserts before anything is committed (SPEC §6.4)
    --status   rebuild status.json from models.json

A model that stops being supported is marked, never deleted. Every status change needs the same
observation from two successful runs of the same source at least five hours apart; pending
observations live in .availability-state/ (restored by actions/cache in CI), and only confirmed
transitions plus one heartbeat a day reach git. stdlib only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from backend import availability as av  # noqa: E402
from providers import canonical_provider, provider_slug  # noqa: E402
from scripts.pipeline_io import write_atomic  # noqa: E402

DATA = ROOT / "data/availability"
STATE = ROOT / ".availability-state"
RAW_LIMIT = 2 * 1024 * 1024
FIRST = av.FIRST_PARTY
# Third-party platforms report under the company that operates them (D-28).
PLATFORM_OPERATORS = {"tinker": "Thinking Machines Lab", "vertex": "Google"}
EXT = {"text/markdown": "md", "text/plain": "txt", "application/json": "json"}

# SPEC §6.4. URLs marked live were fetched from this container; the rest are confirmed by the
# first CI run (dry_run, then real). Meta and Moonshot stay disabled until a dry run confirms them.
SOURCE_TABLE = [
    ("anthropic-deprecations-md", "Anthropic", FIRST, "lifecycle", "https://platform.claude.com/docs/en/about-claude/model-deprecations.md", "anthropic_md", True, "2026-10-22"),
    ("anthropic-models-md", "Anthropic", FIRST, "models-list", "https://platform.claude.com/docs/en/about-claude/models/overview.md", "anthropic_overview_md", True, "2026-10-22"),
    ("openai-deprecations", "OpenAI", FIRST, "lifecycle", "https://developers.openai.com/api/docs/deprecations", "openai_deprecations_html", True, None),
    ("openai-models", "OpenAI", FIRST, "models-list", "https://developers.openai.com/api/docs/models", "openai_models_presence", True, None),
    ("google-deprecations", "Google", FIRST, "lifecycle", "https://ai.google.dev/gemini-api/docs/deprecations", "google_deprecations_html", True, None),
    ("google-models", "Google", FIRST, "models-list", "https://ai.google.dev/gemini-api/docs/models", "presence", True, None),
    ("google-pricing", "Google", FIRST, "lifecycle", "https://ai.google.dev/gemini-api/docs/pricing", "google_shutdown_sentence", True, None),
    ("vertex-model-versions", "Google", "vertex", "lifecycle", "https://cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions", "vertex_model_versions_html", True, None),
    ("deepseek-pricing", "DeepSeek", FIRST, "models-list", "https://api-docs.deepseek.com/quick_start/pricing/", "deepseek_pricing_text", True, None),
    ("qwen-deprecation", "Alibaba", FIRST, "lifecycle", "https://platform.qianwenai.com/docs/changelog/model-deprecation", "qwen_deprecation_html", True, None),
    ("qwen-models", "Alibaba", FIRST, "models-list", "https://www.qianwenai.com/models", "presence", True, None),
    ("mistral-lifecycle", "Mistral AI", FIRST, "lifecycle", "https://docs.mistral.ai/inference/model-lifecycle", "mistral_lifecycle_html", True, None),
    ("mistral-models", "Mistral AI", FIRST, "models-list", "https://docs.mistral.ai/models", "presence", True, None),
    ("tinker-models-json", "Thinking Machines Lab", "tinker", "models-list", "https://tinker-docs.thinkingmachines.ai/tinker/models.json", "tinker_json", True, None),
    ("tinker-retired", "Thinking Machines Lab", "tinker", "lifecycle", "https://tinker-docs.thinkingmachines.ai/tinker/models/", "tinker_retired_html", True, None),
    ("minimax-paygo", "MiniMax", FIRST, "models-list", "https://platform.minimax.io/docs/guides/pricing-paygo", "minimax_html", True, None),
    ("minimax-release-notes", "MiniMax", FIRST, "changelog", "https://platform.minimax.io/docs/release-notes/models", "minimax_html", False, None),
    ("zai-pricing", "Z.ai", FIRST, "models-list", "https://docs.z.ai/guides/overview/pricing.md", "presence", True, None),
    ("xai-models", "SpaceXAI", FIRST, "models-list", "https://docs.x.ai/developers/models", "xai_models_presence", True, None),
    ("xai-release-notes", "SpaceXAI", FIRST, "changelog", "https://docs.x.ai/release-notes.md", "xai_migration_md", True, None),
    ("mimo-paygo", "Xiaomi", FIRST, "models-list", "https://mimo.mi.com/docs/en-US/price/pay-as-you-go", "presence", True, None),
    ("meta-models", "Meta", FIRST, "models-list", "https://ai.developer.meta.com/docs/models/", "meta_models_presence", False, None),
    ("moonshot-platform", "Moonshot AI", FIRST, "models-list", "https://platform.kimi.ai/", "presence", False, None),
]
SOURCE_NOTES = {
    "anthropic-models-md": "Names legacy models by display name only, so an id missing from its API ID row is not evidence of removal: hits only, no misses.",
    "anthropic-deprecations-md": "Dates apply to Anthropic-operated platforms (Claude API, Claude Platform on AWS, Microsoft Foundry); Bedrock and Google Cloud set their own.",
    "openai-models": "JS-heavy docs: when the known ids are not in the served HTML the source fails instead of reporting misses.",
    "qwen-models": "The current model list page (history batch source qwen-models). The changelog at platform.qianwenai.com/docs/changelog/models lists retired models too, so presence there would not mean availability.",
    "minimax-release-notes": "Layout never seen; disabled until a reviewed adapter exists.",
    "zai-pricing": "The .md variant is tried first; the HTML page is the fallback.",
    "meta-models": "UNVERIFIED URL; disabled until the first dry run confirms it.",
    "moonshot-platform": "UNVERIFIED URL; disabled until the first dry run confirms it.",
    "vertex-model-versions": "Vertex AI platform rows only (D-28); never the Gemini API's status.",
    "tinker-models-json": "Tinker platform rows only (D-28): a model leaving Tinker says nothing about its maker's API.",
    "tinker-retired": "Tinker platform rows only (D-28).",
}
FALLBACK_URLS = {"zai-pricing": ["https://docs.z.ai/guides/overview/pricing"]}
EXTRA_HOSTS = {"vertex-model-versions": ["docs.cloud.google.com"]}


# ------------------------------------------------------------------------------------- reading


def read_json(path, default=None):
    path = Path(path)
    if not path.is_file():
        return default
    return json.loads(path.read_text())


def write_text(path, text):
    write_atomic(Path(path), text.encode())


def catalog_models(root):
    """The score catalog's identities in file order (75 at the time of writing)."""
    models = {}
    for path in sorted((root / "data/scores").glob("*.json")):
        for model in json.loads(path.read_text()).get("models", []):
            models.setdefault(model["id"], model)
    return models


def ledger_index(ledger):
    owner = {}
    for model in ledger.get("models", []):
        for api_id in model.get("apiIds", []):
            owner.setdefault((model["provider"], av.fold(api_id)), model)
    return owner


def batch_sha(manifest):
    return {entry["file"]: entry["sha256"] for entry in manifest.get("from", [])}


def sku_kind(model_id, conditions):
    """Classified from the catalog's own pricing conditions, the reviewed text that says whether an
    identity is an API product. Thirteen identities are configurations, not SKUs."""
    text = conditions or ""
    if text.startswith("Benchmark harness configuration"):
        return "harness-config"
    if text.startswith("Base checkpoint"):
        return "base-checkpoint"
    if text.startswith("Internal evaluation configuration"):
        return "internal-eval-config"
    if text.startswith("Restricted"):
        return "restricted"
    return "api"


def first_sentence(text):
    match = re.match(r"(.+?[.;])(\s|$)", text or "")
    return match.group(1) if match else (text or "")


# --------------------------------------------------------------------------------------- seed


def build_sources(lifecycle_rows):
    sources = []
    known_hosts = set()
    for source_id, provider, platform, role, url, adapter, enabled, live in SOURCE_TABLE:
        host = urlsplit(url).hostname
        known_hosts.add(host)
        hosts = sorted({host, *[urlsplit(u).hostname for u in FALLBACK_URLS.get(source_id, [])], *EXTRA_HOSTS.get(source_id, [])})
        sources.append({
            "id": source_id, "provider": provider, "platform": platform, "role": role, "url": url,
            "fallbackUrls": FALLBACK_URLS.get(source_id, []), "format": "markdown" if url.endswith(".md") else "json" if url.endswith(".json") else "html",
            "adapter": adapter, "adapterVersion": av.ADAPTERS[adapter][1], "allowHosts": hosts, "enabled": enabled,
            "misses": source_id != "anthropic-models-md", "confirmedLive": live, "needsApiKey": False,
            "notes": SOURCE_NOTES.get(source_id, "Confirmed on the first CI run (dry run, then real)."),
        })
    seen = set()
    for row in lifecycle_rows:
        url = av.clean_url(row.get("sourceUrl"))
        if not url or urlsplit(url).hostname in known_hosts or url in seen:
            continue
        seen.add(url)
        digest = hashlib.sha256(url.encode()).hexdigest()[:8]
        slug = re.sub(r"[^a-z0-9]+", "-", urlsplit(url).hostname.lower()).strip("-")
        provider = row["provider"]
        platform = row.get("platform") or FIRST
        sources.append({
            "id": f"history-{slug}-{digest}", "provider": PLATFORM_OPERATORS.get(platform, provider), "platform": platform,
            "role": "lifecycle", "url": url, "fallbackUrls": [], "format": "html", "adapter": "presence",
            "adapterVersion": av.ADAPTERS["presence"][1], "allowHosts": [urlsplit(url).hostname], "enabled": False,
            "misses": False, "confirmedLive": None, "needsApiKey": False,
            "notes": "Lifecycle source cited by the sourced history; disabled until a human reviews it and picks an adapter.",
        })
    return sources


def row_api_ids(row):
    """The API ids a lifecycle row names. A set ("x (snapshots)") or a note is no id: it cannot be
    found on a page, so it can neither identify a row nor be missed by the monitor."""
    return av.lifecycle_api_ids(row.get("apiId") or "")[0]


def build_identities(catalog, pricing, ledger, lifecycle_rows, sources):
    """identities.json: the 75 catalog identities, the ledger-only API ids from the lifecycle rows,
    and the third-party platform rows (D-28). Matching is by exact API id (case-folded), never fuzzy.
    A row's ledgerId is the ledger model whose apiIds hold its API id, never a slug of the raw string."""
    owner = ledger_index(ledger)
    ledger_ids = {model["id"] for model in ledger.get("models", [])}
    by_catalog = {model["id"]: model for model in ledger.get("models", []) if not model["id"].startswith("ledger:")}
    identities, by_api = [], {}

    def source_ids(provider, platform, urls=()):
        return [s["id"] for s in sources
                if s["platform"] == platform and s["provider"] == provider and (not s["id"].startswith("history-") or s["url"] in {av.clean_url(u) for u in urls})]

    for model_id, model in catalog.items():
        provider = canonical_provider(model["provider"]) or model["provider"]
        price = pricing.get(model_id, {})
        kind = sku_kind(model_id, price.get("conditions"))
        ledger_model = by_catalog.get(model_id)
        api_ids = list(ledger_model.get("apiIds", [])) if (ledger_model and kind in av.CALLABLE_SKUS) else []
        holder = next((m for m in ledger.get("models", []) if model_id in m.get("catalog", {}).get("scoreIdentities", [])), None)
        identity = {
            "key": f"{provider_slug(provider)}:{model_id}", "name": model.get("name"), "provider": provider, "platform": FIRST,
            "catalogModelId": model_id, "ledgerId": holder["id"] if holder else None, "skuKind": kind,
            "apiIds": [{"id": api_id, "aliasOf": None} for api_id in api_ids], "sourceIds": source_ids(provider, FIRST) if api_ids else [],
        }
        identities.append(identity)
        for api_id in api_ids:
            by_api[(FIRST, provider, av.fold(api_id))] = identity
    for row in lifecycle_rows:
        platform = row.get("platform") or FIRST
        provider = PLATFORM_OPERATORS.get(platform, canonical_provider(row["provider"]) or row["provider"])
        for api_id in row_api_ids(row):
            found = by_api.get((platform, provider, av.fold(api_id)))
            if found:
                if row.get("sourceUrl") and row["sourceUrl"] not in found.setdefault("_urls", []):
                    found["_urls"].append(row["sourceUrl"])
                continue
            name = row.get("model") if row.get("model") and len(row_api_ids(row)) == 1 else api_id
            if platform == FIRST:
                held = owner.get((provider, av.fold(api_id)))
                if held and not held["id"].startswith("ledger:") and held["id"] in catalog:
                    identity = next(i for i in identities if i["catalogModelId"] == held["id"])
                    identity["apiIds"].append({"id": api_id, "aliasOf": None})
                    identity["sourceIds"] = identity["sourceIds"] or source_ids(provider, FIRST)
                    by_api[(FIRST, provider, av.fold(api_id))] = identity
                    continue
                identity = {
                    "key": f"{provider_slug(provider)}:{av.fold(api_id)}", "name": name,
                    "provider": provider, "platform": FIRST, "catalogModelId": None,
                    # Only the ledger model that holds this exact id; a slug of the raw string could
                    # name a model the ledger does not have, or another model's id.
                    "ledgerId": held["id"] if held else None, "skuKind": "api",
                    "apiIds": [{"id": api_id, "aliasOf": None}], "sourceIds": source_ids(provider, FIRST), "_urls": [row.get("sourceUrl")],
                }
            else:
                maker = canonical_provider(row.get("modelMaker") or row["provider"]) or row["provider"]
                held = owner.get((maker, av.fold(api_id)))
                identity = {
                    "key": f"{platform}:{av.fold(api_id)}", "name": name, "provider": provider,
                    "platform": platform, "modelMaker": maker if maker != provider else None,
                    "catalogModelId": held["id"] if held and not held["id"].startswith("ledger:") and held["id"] in catalog else None,
                    "ledgerId": held["id"] if held and held["id"] in ledger_ids else None, "skuKind": "api",
                    "apiIds": [{"id": api_id, "aliasOf": None}], "sourceIds": source_ids(provider, platform), "_urls": [row.get("sourceUrl")],
                }
            identities.append(identity)
            by_api[(platform, provider, av.fold(api_id))] = identity
    for identity in identities:
        urls = identity.pop("_urls", [])
        if identity["apiIds"]:
            extra = source_ids(identity["provider"], identity["platform"], urls)
            identity["sourceIds"] = sorted(set(identity["sourceIds"]) | set(extra), key=extra.index)
    keys = [i["key"] for i in identities]
    if len(keys) != len(set(keys)):
        raise SystemExit(f"duplicate identity keys: {sorted(k for k in keys if keys.count(k) > 1)[:5]}")
    return identities


CHECK_RANK = {"confirmed": 0, "unverified": 1, "rejected": 2}


def rows_for(identity, lifecycle_rows):
    ids = {av.fold(a["id"]) for a in identity["apiIds"]}
    matches = []
    for index, row in enumerate(lifecycle_rows):
        named = [api_id for api_id in row_api_ids(row) if av.fold(api_id) in ids]
        if not named:
            continue
        platform = row.get("platform") or FIRST
        provider = PLATFORM_OPERATORS.get(platform, canonical_provider(row["provider"]) or row["provider"])
        if platform != identity["platform"] or provider != identity["provider"]:
            continue
        matches.append((index, row, named[0]))
    order = [av.fold(a["id"]) for a in identity["apiIds"]]

    def rank(triple):
        index, row, api_id = triple
        return (CHECK_RANK.get(row.get("check"), 3), row.get("providerState") is None,
                (row.get("retirementDateKind") or "none") == "none", order.index(av.fold(api_id)), index)

    return [row for _, row, _ in sorted(matches, key=rank)]


def history_evidence(row, shas):
    batch_file = f"{row['batch']}.verified.json" if f"{row['batch']}.verified.json" in shas else f"{row['batch']}.json"
    return {
        # The sha is the history batch's, which is what this claim was read from; the page itself
        # was checked by the history verifiers, and the monitor adds its own document sha later.
        "sourceId": f"history:{row['batch']}", "url": av.clean_url(row.get("sourceUrl")), "sha256": shas.get(batch_file),
        "checkedAt": (row.get("verification") or {}).get("checkedOn"),
        "snippet": av.snippet_of(row.get("evidence") or ""), "ref": row.get("ref"),
    }


def replacement_of(value, owner, provider):
    if not value:
        return None
    text = value.strip()
    if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/@-]*", text):
        held = owner.get((provider, av.fold(text)))
        return {"apiId": text, "modelId": held["id"] if held else None}
    return {"apiId": None, "modelId": None, "name": text}


def raw_evidence(root, raw_path, url, pattern, checked_at):
    """Evidence from a snapshot already retained in the repo, quoted verbatim."""
    body = (root / raw_path).read_bytes()
    text = av.parse_html({"body": body}).text
    found = re.search(pattern, text)
    if not found:
        raise SystemExit(f"{raw_path}: expected text not found for migration evidence")
    return {"sourceId": "migrated:freshness-audit", "url": url, "finalUrl": url, "sha256": hashlib.sha256(body).hexdigest(),
            "rawPath": raw_path, "checkedAt": checked_at, "adapter": "apiLifecycle-migration", "adapterVersion": 1,
            "snippet": av.snippet_of(found.group(0))}


MIGRATION = {
    "retired-alias-routes-to-v4-1-flash": {
        "status": "retired", "routesTo": "DeepSeek-V4.1-Flash", "providerState": "Retired (legacy alias routes to DeepSeek-V4.1-Flash)",
        "raw": "data/frontier/raw/2026-09-12/deepseek-v4-1-flash-release.html", "url": "https://www.deepseek.com/en/news/deepseek-v4-1-flash/",
        "pattern": r"V4-Flash & V4-Flash-Vision-Exp are retired\. For compatibility, [^.]+\.", "checkedAt": "2026-09-12",
    },
    "continued-service-in-current-pricing-docs": {
        "status": "available", "providerState": "Available (scheduled reroute withdrawn)",
        "raw": "data/pricing/raw/2026-09-12/deepseek-api-pricing.html", "url": "https://api-docs.deepseek.com/quick_start/pricing/",
        "pattern": r"\(2\) In response to user demand, we have decided to continue providing API services for DeepSeek V4 Pro after [^.]+\.",
        "checkedAt": "2026-09-12",
    },
}


def empty_row(identity):
    return {
        "key": identity["key"], "modelId": identity.get("catalogModelId") or identity.get("ledgerId"),
        "catalogModelId": identity.get("catalogModelId"), "name": identity.get("name"), "provider": identity["provider"],
        "platform": identity["platform"], "modelMaker": identity.get("modelMaker"), "skuKind": identity["skuKind"],
        "apiIds": [a["id"] for a in identity["apiIds"]],
        "status": "unknown", "providerState": None, "deprecatedAt": None, "retirementDate": None, "retirementDateKind": "none",
        "retirementNotBefore": None, "lastSupportedDate": None, "replacement": None, "routesTo": None, "conflict": None,
        "statusSince": None, "firstSeen": None, "lastSeen": None, "lastCheckedAt": None, "origin": "unchecked",
        "evidence": [], "history": [],
    }


def seed_models(root, identities, lifecycle_rows, pricing, audit, manifest, ledger, *, build_date, built_at):
    """SPEC §7.4. Confirmed history rows set the status from their dates; unverified rows stay
    `unknown` and keep their claim only for the Why? disclosure; the 13 configurations are
    `not-applicable`; the five apiLifecycle notes migrate as routesTo/conflict (D-13)."""
    shas = batch_sha(manifest)
    owner = ledger_index(ledger)
    migrations = {m["modelId"]: m for m in audit.get("models", []) if m.get("apiLifecycle")}
    rows, lines, scopes = [], [], {}
    for identity in identities:
        row = empty_row(identity)
        if identity["skuKind"] not in av.CALLABLE_SKUS:
            price = pricing.get(identity.get("catalogModelId"), {})
            row.update({"status": "not-applicable", "origin": "catalog", "statusSince": (price.get("verifiedAt") or "")[:10] or None,
                        "lastCheckedAt": price.get("verifiedAt")})
            row["evidence"].append({"sourceId": f"pricing:{price.get('sourceId')}", "url": price.get("sourceUrl"), "finalUrl": price.get("sourceUrl"),
                                    "sha256": price.get("sha256"), "rawPath": price.get("rawPath"), "checkedAt": price.get("verifiedAt"),
                                    "adapter": "catalog-conditions", "adapterVersion": 1, "snippet": av.snippet_of(first_sentence(price.get("conditions")))})
        else:
            matches = rows_for(identity, lifecycle_rows)
            primary = matches[0] if matches else None
            if primary and primary.get("check") == "confirmed":
                status, since = av.status_from_lifecycle(primary, build_date)
                if status:
                    provider = canonical_provider(primary.get("modelMaker") or primary["provider"]) or identity["provider"]
                    kind = primary.get("retirementDateKind") or "none"
                    if kind not in av.DATE_KINDS:
                        kind = "none"  # e.g. third-party-platform: the platform field already says where
                    row.update({
                        "status": status, "providerState": primary.get("providerState"), "deprecatedAt": primary.get("deprecationDate"),
                        "retirementDate": primary.get("retirementDate") if kind == "exact" else None, "retirementDateKind": kind,
                        "retirementNotBefore": primary.get("retirementNotBefore") if kind == "not-before" else None,
                        "replacement": replacement_of(primary.get("replacement"), owner, provider),
                        "routesTo": primary.get("routesTo"), "conflict": primary.get("conflict"), "statusSince": since,
                        "lastCheckedAt": (primary.get("verification") or {}).get("checkedOn"), "origin": "history-confirmed",
                    })
                    if primary.get("platformScope"):
                        scopes.setdefault(f"{identity['provider']}|{identity['platform']}", primary["platformScope"])
                    row["evidence"] = [history_evidence(r, shas) for r in matches if r.get("check") == "confirmed"]
                    held_ids = {av.fold(a["id"]) for a in identity["apiIds"]}
                    named = next(i for i in row_api_ids(primary) if av.fold(i) in held_ids)
                    support, sentence = av.last_supported(primary.get("evidence") or "", named)
                    row["lastSupportedDate"] = support
                    for r in matches[1:]:
                        if r.get("conflict") and not row["conflict"]:
                            row["conflict"] = r["conflict"]
                else:
                    primary = None
            if primary is None or primary.get("check") != "confirmed":
                claim = next((r for r in matches if r.get("check") in ("unverified", "rejected")), None)
                if claim:
                    row["origin"] = "history-unverified"
                    row["unverifiedClaim"] = {
                        "providerState": claim.get("providerState"), "deprecationDate": claim.get("deprecationDate"),
                        "retirementDate": claim.get("retirementDate"), "retirementDateKind": claim.get("retirementDateKind"),
                        "retirementNotBefore": claim.get("retirementNotBefore"), "sourceUrl": av.clean_url(claim.get("sourceUrl")),
                        "snippet": av.snippet_of(claim.get("evidence") or ""), "check": claim.get("check"),
                        "reason": claim.get("checkReason"),
                    }
                    if claim.get("conflict"):
                        row["conflict"] = claim["conflict"]
            note = migrations.get(identity.get("catalogModelId"))
            if note:
                rule = MIGRATION[note["apiLifecycle"]]
                evidence = raw_evidence(root, rule["raw"], rule["url"], rule["pattern"], rule["checkedAt"])
                if note["apiLifecycle"] == "continued-service-in-current-pricing-docs":
                    row["conflict"] = {"sources": [note["lifecycleSourceUrl"], note["earlierAnnouncementUrl"]], "note": note.get("notes")}
                if row["status"] == "unknown":
                    row.update({"status": rule["status"], "providerState": rule["providerState"], "origin": "migrated-apiLifecycle",
                                "statusSince": rule["checkedAt"], "lastCheckedAt": rule["checkedAt"]})
                    row["evidence"] = []
                if rule.get("routesTo") and not row["routesTo"]:
                    row["routesTo"] = rule["routesTo"]
                row["migratedFrom"] = f"freshness-audit.apiLifecycle: {note['apiLifecycle']}"
                row["evidence"].append(evidence)
        if row["status"] != "unknown":
            # The seed's step opens the row's own history too, so the Why? list always says where a
            # status came from; history.jsonl keeps the snippet and sha.
            row["history"].append({"at": built_at, "from": "unknown", "to": row["status"],
                                   "sourceId": row["evidence"][0]["sourceId"], "runIds": ["seed", "seed"]})
            lines.append({"at": built_at, "key": row["key"], "from": "unknown", "to": row["status"], "sourceId": row["evidence"][0]["sourceId"],
                          "runIds": ["seed", "seed"], "sha256": row["evidence"][0].get("sha256"),
                          "snippet": row["evidence"][0].get("snippet"), "rawPath": row["evidence"][0].get("rawPath")})
        rows.append(row)
    models = {"schemaVersion": av.SCHEMA_VERSION, "builtAt": built_at, "seededAt": built_at,
              "policy": {"minHoursBetweenObservations": av.MIN_GAP_HOURS, "staleAfterHours": av.STALE_AFTER_HOURS,
                         "massChangeShare": av.MASS_CHANGE_SHARE, "massChangeTotal": av.MASS_CHANGE_TOTAL},
              "evidenceNotes": EVIDENCE_NOTES, "platformScopes": scopes, "recentChanges": [], "models": rows}
    return models, lines


def build_seed(root, *, today=None, now=None):
    """The seed's sources, identities, rows and history lines, built in memory from the sourced
    history; nothing is written. Tests read this, so they never depend on what the monitor has
    since committed."""
    now = now or datetime.now(timezone.utc)
    build_date = today or now.date().isoformat()
    built_at = av.now_iso(now)
    lifecycle = read_json(root / "data/history/lifecycle.json")["lifecycle"]
    ledger = read_json(root / "data/releases/ledger.json")
    manifest = read_json(root / "data/history/manifest.json")
    audit = read_json(root / "data/frontier/freshness-audit.json")
    pricing = {row["modelId"]: row for row in read_json(root / "data/pricing/models.json")["models"]}
    catalog = catalog_models(root)
    sources = build_sources(lifecycle)
    identities = build_identities(catalog, pricing, ledger, lifecycle, sources)
    models, lines = seed_models(root, identities, lifecycle, pricing, audit, manifest, ledger, build_date=build_date, built_at=built_at)
    return sources, identities, models, lines, build_date, built_at


def seed(root, *, today=None, now=None):
    sources, identities, models, lines, build_date, built_at = build_seed(root, today=today, now=now)
    checks = {"schemaVersion": av.SCHEMA_VERSION, "runAt": None, "seededAt": built_at, "lastRun": None, "lastScheduledRunAt": None,
              "sources": {s["id"]: source_check(s) for s in sources}}
    target = root / "data/availability"
    write_text(target / "sources.json", av.dump_json({"schemaVersion": av.SCHEMA_VERSION, "sources": sources}))
    write_text(target / "identities.json", av.dump_json({"schemaVersion": av.SCHEMA_VERSION, "reviewedOn": build_date,
                                                         "notes": IDENTITY_NOTES, "identities": identities}))
    write_text(target / "models.json", av.dump_models(models))
    write_text(target / "status.json", av.dump_rows_json(av.derive_status(models), "rows"))
    write_text(target / "checks.json", av.dump_json(checks))
    write_text(target / "history.jsonl", "".join(json.dumps(line, ensure_ascii=False) + "\n" for line in lines))
    write_text(target / "discovered.json", av.dump_json({"schemaVersion": av.SCHEMA_VERSION, "discovered": []}))
    return models, identities, sources


EVIDENCE_NOTES = [
    "sourceId history:<batch>: a sourced-history claim, checked by the history verifiers on checkedAt; sha256 is that batch file's, ref is the record.",
    "sourceId pricing:<id>: the catalog's reviewed pricing conditions; sha256 and rawPath are the retained pricing page.",
    "sourceId migrated:freshness-audit: an apiLifecycle note moved here (D-13); sha256 and rawPath are the retained page it quotes.",
    "Any other sourceId is a monitor source in sources.json; sha256 is the fetched document's.",
]


IDENTITY_NOTES = [
    "Reviewed mapping from catalog and ledger identities to provider API ids. Exact ids only (case-folded), never fuzzy.",
    "Catalog API ids come from the release ledger's curated catalogApiIds (data/releases/identity-map.json); configurations carry none.",
    "Ledger-only identities are API ids named by sourced lifecycle rows that no catalog identity owns (U-4).",
    "Platform rows (Tinker, Vertex AI) belong to the platform operator and never speak for the model maker (D-28).",
    "skuKind comes from the catalog's reviewed pricing conditions: 8 harness configurations, 3 base checkpoints and 2 internal evaluation configurations are not API products.",
]


def source_check(source, previous=None):
    previous = previous or {}
    return {"provider": source["provider"], "platform": source["platform"], "role": source["role"], "enabled": source["enabled"],
            "url": source["url"], "lastCheckedAt": previous.get("lastCheckedAt"), "lastSuccessAt": previous.get("lastSuccessAt"),
            "status": previous.get("status", "pending"), "consecutiveFailures": previous.get("consecutiveFailures", 0),
            "failingSince": previous.get("failingSince"), "sha256": previous.get("sha256"), "error": previous.get("error")}


# ---------------------------------------------------------------------------------------- run


def fetch_source(source, state, fetch, *, today):
    """Fetch one source (conditional GET, two tries) and run its adapter. Never raises."""
    from backend.fetcher import retrieve_with_retries
    http = state.setdefault("http", {}).setdefault(source["id"], {})
    urls = [source["url"], *source.get("fallbackUrls", [])]
    last_error = None
    for url in urls:
        try:
            result = (fetch or retrieve_with_retries)(url, set(source["allowHosts"]), conditional={
                "etag": http.get("etag") if http.get("url") == url else None,
                "lastModified": http.get("lastModified") if http.get("url") == url else None})
            body = result["body"]
            if result.get("httpStatus") == 304:
                cached = STATE_DIR / "snapshots" / f"{source['id']}.body"
                if not cached.is_file():
                    result = (fetch or retrieve_with_retries)(url, set(source["allowHosts"]), conditional=None)
                    body = result["body"]
                else:
                    body = cached.read_bytes()
            return {"ok": True, "url": url, "result": {**result, "body": body}}
        except Exception as error:  # noqa: BLE001 - every failure is a failed source, reported in checks.json
            last_error = f"{url}: {error}"
    return {"ok": False, "error": str(last_error)[:300]}


STATE_DIR = STATE


def breaker_lines(proposed, rows):
    """The diff a human approves: status changes first, then field-only changes by field, so a
    line never reads "available -> available"."""
    moves = [c for c in proposed if c["from"] != c["to"]]
    fields = [c for c in proposed if c["from"] == c["to"]]
    lines = [f"- {c['key']}: {c['from']} -> {c['to']} ({c['sourceId']}, runs {', '.join(c['runIds'])})" for c in moves]
    if fields:
        lines += ([""] if lines else []) + ["Status unchanged; only these fields would change:"]
        for c in fields:
            row = rows.get(c["key"], {})
            diff = "; ".join(f"{name} {row.get(name)!r} -> {value!r}" for name, value in sorted(c["changes"].items()) if name != "status")
            lines.append(f"- {c['key']} ({c['from']}): {diff} ({c['sourceId']}, runs {', '.join(c['runIds'])})")
    return "\n".join(lines)


def run(root, *, run_id, now=None, fetch=None, dry_run=False, allow_mass_change=(), allow_reversal=(), only=None, state_dir=None):
    """One monitor run. Returns a summary; writes data only when not a dry run and the breaker holds."""
    global STATE_DIR
    STATE_DIR = Path(state_dir) if state_dir else STATE
    now = now or datetime.now(timezone.utc)
    run_at = av.now_iso(now)
    today = now.date().isoformat()
    target = root / "data/availability"
    sources = read_json(target / "sources.json")["sources"]
    identities = read_json(target / "identities.json")["identities"]
    models = read_json(target / "models.json")
    checks = read_json(target / "checks.json")
    pending = read_json(STATE_DIR / "pending.json", {})
    state = {"http": read_json(STATE_DIR / "http.json", {})}
    discovered = read_json(target / "discovered.json", {"schemaVersion": 1, "discovered": []})
    rows = {row["key"]: row for row in models["models"]}
    known = {(i["platform"], av.fold(a["id"])) for i in identities for a in i["apiIds"]}
    results, issues, log = {}, [], {"runId": run_id, "runAt": run_at, "dryRun": dry_run, "sources": {}}
    run_dir = STATE_DIR / "run"
    for source in sources:
        if not source["enabled"] or (only and source["id"] not in only):
            continue
        mapped = [i for i in identities if source["id"] in i.get("sourceIds", []) and i["skuKind"] in av.CALLABLE_SKUS]
        fetched = fetch_source(source, state, fetch, today=today)
        previous = checks["sources"].get(source["id"]) or source_check(source)
        entry = source_check(source, previous)
        entry["lastCheckedAt"] = run_at
        outcome = {"sourceId": source["id"], "ok": False, "role": source["role"], "misses": source.get("misses", True),
                   "adapter": source["adapter"], "adapterVersion": source["adapterVersion"], "observations": []}
        if fetched["ok"]:
            result = fetched["result"]
            body = result["body"]
            digest = hashlib.sha256(body).hexdigest()
            ctx = {"sourceId": source["id"], "platform": source["platform"], "provider": source["provider"], "today": today,
                   "layout": source.get("layout"),
                   "mappedApiIds": [a["id"] for i in mapped for a in i["apiIds"]],
                   "expectedApiIds": [a["id"] for i in mapped if rows.get(i["key"], {}).get("status") in ("available", "deprecated")
                                      for a in i["apiIds"][:1]] if source["role"] == "models-list" else []}
            try:
                observations = av.run_adapter(source["adapter"], [{"body": body, "url": fetched["url"], "contentType": result.get("contentType")}], ctx)
                # Ids the page names anywhere, so a notice or a sentence never reads as a miss.
                outcome["mentioned"] = av.printed_ids([{"body": body}], ctx["mappedApiIds"]) if source["role"] == "models-list" else set()
                outcome.update({"ok": True, "observations": observations,
                                "document": {"url": fetched["url"], "finalUrl": result.get("finalUrl"), "sha256": digest, "rawPath": None,
                                             "contentType": result.get("contentType")}})
                entry.update({"status": "ok", "lastSuccessAt": run_at, "consecutiveFailures": 0, "failingSince": None, "sha256": digest, "error": None})
                http_state = state["http"].setdefault(source["id"], {})
                http_state.update({"url": fetched["url"], "etag": result.get("etag") or None, "lastModified": result.get("lastModified") or None, "sha256": digest})
                write_atomic(STATE_DIR / "snapshots" / f"{source['id']}.body", body)
                ext = EXT.get((result.get("contentType") or "").split(";")[0].strip(), "md" if fetched["url"].endswith(".md") else "html")
                write_atomic(run_dir / "raw" / f"{source['id']}.{ext}", body)
                outcome["ext"] = ext
                for obs in observations:
                    if (obs["platform"], av.fold(obs["apiId"])) not in known and obs["kind"] in ("lifecycle", "presence"):
                        if not any(d["apiId"].casefold() == obs["apiId"].casefold() and d["platform"] == obs["platform"] for d in discovered["discovered"]):
                            discovered["discovered"].append({"apiId": obs["apiId"], "provider": source["provider"], "platform": obs["platform"],
                                                             "sourceId": source["id"], "status": obs["status"], "snippet": obs["snippet"], "firstSeen": run_at})
            except av.LayoutError as error:
                outcome["error"] = f"layout: {error}"
        else:
            outcome["error"] = fetched["error"]
        if not outcome["ok"]:
            entry.update({"status": "error", "consecutiveFailures": previous.get("consecutiveFailures", 0) + 1,
                          "failingSince": previous.get("failingSince") or run_at, "error": str(outcome.get("error"))[:300]})
            if entry["consecutiveFailures"] >= 2:
                issues.append({"title": f"availability-source-broken: {source['id']}",
                               "body": f"{source['url']} failed {entry['consecutiveFailures']} runs in a row (since {entry['failingSince']}). "
                                       f"Last error: {entry['error']}. Its models keep their status and show as stale after 48 hours."})
        checks["sources"][source["id"]] = entry
        results[source["id"]] = outcome
        log["sources"][source["id"]] = {"ok": outcome["ok"], "error": outcome.get("error"), "observations": len(outcome["observations"])}
    reconciled = av.reconcile(models, identities, results, pending, run_id=run_id, now=now, allow_reversal=set(allow_reversal))
    issues += reconciled["issues"]
    tripped = av.circuit_breaker(reconciled["confirmed"], identities, allow_mass_change=set(allow_mass_change))
    log.update({"confirmed": reconciled["confirmed"], "pendingCount": len(reconciled["pending"]), "tripped": tripped, "held": reconciled["held"]})
    if tripped:
        for trip in tripped:
            proposed = [c for c in reconciled["confirmed"] if trip["provider"] in ("all", rows[c["key"]]["provider"])]
            issues.append({"title": f"availability-circuit-breaker: {trip['provider']}",
                           "body": f"Run {run_id} would change {trip['changes']} of {trip['mapped']} mapped models. Nothing was written; "
                                   f"pending observations are kept. If the docs really changed, dispatch with allow_mass_change: {trip['provider']}.\n\n"
                                   + breaker_lines(proposed, rows)})
        # Nothing is written. The confirmed observations are still in pending (an entry leaves
        # pending only once the committed row says what it says), so the next run confirms them
        # again, and applies them once a human allows it.
    write_atomic(run_dir / f"{run_id}.json", (json.dumps(log, indent=2, default=str) + "\n").encode())
    write_atomic(run_dir / "issues.json", (json.dumps(issues, indent=2) + "\n").encode())
    if dry_run:
        return {"runId": run_id, "dryRun": True, "confirmed": reconciled["confirmed"], "tripped": tripped, "issues": issues, "results": results}
    write_atomic(STATE_DIR / "pending.json", (json.dumps(reconciled["pending"], indent=2, sort_keys=True) + "\n").encode())
    write_atomic(STATE_DIR / "http.json", (json.dumps(state["http"], indent=2, sort_keys=True) + "\n").encode())
    checks["runAt"] = run_at
    # The site says "Checked every 6 hours by a scheduled job" only once that job has really run;
    # a run from a developer's machine is recorded as local.
    scheduled = os.environ.get("GITHUB_ACTIONS") == "true"
    checks["lastRun"] = {"id": run_id, "at": run_at, "kind": "scheduled" if scheduled else "local"}
    if scheduled:
        checks["lastScheduledRunAt"] = run_at
    write_text(target / "checks.json", av.dump_json(checks))
    if tripped:
        return {"runId": run_id, "dryRun": False, "confirmed": [], "tripped": tripped, "issues": issues, "results": results}
    new_models = reconciled["models"]
    changed_sources = {c["sourceId"] for c in reconciled["confirmed"]}
    for source_id in changed_sources:
        outcome = results[source_id]
        body = (run_dir / "raw" / f"{source_id}.{outcome['ext']}").read_bytes()
        if len(body) <= RAW_LIMIT:
            raw_path = f"data/availability/raw/{today}/{source_id}.{outcome['ext']}"
            write_atomic(root / raw_path, body)
            write_atomic(root / raw_path.replace(f".{outcome['ext']}", ".meta.json"), av.dump_json({
                "sourceId": source_id, "url": outcome["document"]["url"], "finalUrl": outcome["document"]["finalUrl"],
                "retrievedAt": run_at, "contentType": outcome["document"].get("contentType"), "sha256": outcome["document"]["sha256"],
                "bytes": len(body), "runId": run_id}).encode())
            for change in reconciled["confirmed"]:
                if change["sourceId"] == source_id:
                    change["evidence"]["rawPath"] = raw_path
    lines = av.apply_confirmed(new_models, reconciled["confirmed"], run_at=run_at)
    if reconciled["confirmed"] or new_models != models:
        new_models["builtAt"] = run_at
    write_text(target / "models.json", av.dump_models(new_models))
    write_text(target / "status.json", av.dump_rows_json(av.derive_status(new_models), "rows"))
    write_text(target / "discovered.json", av.dump_json(discovered))
    if lines:
        with (target / "history.jsonl").open("a", encoding="utf-8") as stream:
            for line in lines:
                stream.write(json.dumps(line, ensure_ascii=False) + "\n")
    summary = run_dir / "transitions.txt"
    write_atomic(summary, "".join(transition_line(rows_after(new_models), c) + "\n" for c in reconciled["confirmed"]).encode())
    return {"runId": run_id, "dryRun": False, "confirmed": reconciled["confirmed"], "tripped": [], "issues": issues, "results": results}


def rows_after(models):
    return {row["key"]: row for row in models["models"]}


def human_date(value):
    parsed = av.parse_date(value[:10]) if isinstance(value, str) else None
    if not parsed:
        return None
    day = date.fromisoformat(parsed)
    return f"{day.day} {day.strftime('%b')} {day.year}"


def transition_line(rows, change):
    row = rows[change["key"]]
    words = {"retired": f"retired {human_date(row.get('retirementDate'))}" if row.get("retirementDate") else "retired",
             "unlisted": "no longer listed", "deprecated": f"retires {human_date(row.get('retirementDate'))}" if row.get("retirementDate") else "deprecated",
             "available": "available"}.get(row["status"], row["status"])
    name = (row.get("apiIds") or [row["key"]])[0]
    return f"{name} · {change['from']} → {change['to']} · {words} · {change['evidence'].get('url')} · runs {','.join(change['runIds'])}"


# -------------------------------------------------------------------------------------- check


def head_models(root):
    try:
        output = subprocess.run(["git", "show", "HEAD:data/availability/models.json"], cwd=root, capture_output=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        return None
    return json.loads(output.stdout)


def check(root):
    """SPEC §6.4 invariants 1-12, plus the schema basics they rest on. Returns the failures."""
    target = root / "data/availability"
    errors = []
    models = read_json(target / "models.json")
    if models is None:
        return ["data/availability/models.json is missing"]
    identities = read_json(target / "identities.json")["identities"]
    sources = {s["id"]: s for s in read_json(target / "sources.json")["sources"]}
    status = read_json(target / "status.json")
    rows = models["models"]
    keys = [row["key"] for row in rows]
    built_at = av.parse_time(models["builtAt"])
    if len(keys) != len(set(keys)):
        errors.append("duplicate row keys in models.json")
    head = head_models(root)
    if head:
        missing = {row["key"] for row in head["models"]} - set(keys)
        if missing:
            errors.append(f"1: rows removed relative to HEAD: {sorted(missing)[:5]}")
    for row in rows:
        key = row["key"]
        if row["status"] not in av.STATUSES:
            errors.append(f"{key}: unknown status {row['status']!r}")
        if row["skuKind"] not in av.SKU_KINDS:
            errors.append(f"{key}: unknown skuKind {row['skuKind']!r}")
        if row["retirementDateKind"] not in av.DATE_KINDS:
            errors.append(f"{key}: unknown retirementDateKind {row['retirementDateKind']!r}")
        if row.get("origin") not in av.ORIGINS:
            errors.append(f"{key}: unknown origin {row.get('origin')!r}")
        if row["status"] != "unknown":
            good = [e for e in row.get("evidence", []) if e.get("url") and e.get("sha256") and e.get("snippet")]
            if not good:
                errors.append(f"2: {key} is {row['status']} without evidence carrying url, sha256 and snippet")
        if row.get("retirementDate") and row["retirementDateKind"] != "exact":
            errors.append(f"3: {key} has a retirementDate with kind {row['retirementDateKind']}")
        if row.get("lastSupportedDate") and not any(av.LAST_SUPPORTED_PHRASE.search(e.get("snippet") or "") for e in row.get("evidence", [])):
            errors.append(f"4: {key} has lastSupportedDate without a last-supported phrase in its evidence")
        if (row["status"] == "not-applicable") != (row["skuKind"] not in av.CALLABLE_SKUS):
            errors.append(f"5: {key} is {row['status']} with skuKind {row['skuKind']}")
        for evidence in row.get("evidence", []):
            raw = evidence.get("rawPath")
            if raw:
                path = root / raw
                if not path.is_file():
                    errors.append(f"6: {key} rawPath {raw} does not exist")
                elif hashlib.sha256(path.read_bytes()).hexdigest() != evidence.get("sha256"):
                    errors.append(f"6: {key} rawPath {raw} does not match its sha256")
        since = av.parse_time(row.get("statusSince"))
        if since and built_at and since > built_at:
            errors.append(f"8: {key} statusSince {row['statusSince']} is after builtAt")
        if row["status"] != "unknown":
            keyed = [e for e in row.get("evidence", []) if sources.get(e.get("sourceId"), {}).get("needsApiKey")]
            if keyed and len(keyed) == len(row.get("evidence", [])):
                errors.append(f"9: {key} rests on a keyed endpoint alone")
        if row.get("platform") == "chatgpt":
            errors.append(f"11: {key} is a ChatGPT row")
    for number, line in enumerate((target / "history.jsonl").read_text().splitlines(), 1):
        entry = json.loads(line)
        if not (isinstance(entry.get("runIds"), list) and len(entry["runIds"]) == 2 and all(entry["runIds"])):
            errors.append(f"7: history.jsonl line {number} lacks two run ids")
    ledger = read_json(root / "data/releases/ledger.json", {"models": []})
    ledger_ids = {m["id"] for m in ledger["models"]}
    catalog = set(catalog_models(root))
    lifecycle = read_json(root / "data/history/lifecycle.json", {"lifecycle": []})["lifecycle"]
    platform_rows = {((r.get("platform") or FIRST), av.fold(api_id)) for r in lifecycle for api_id in row_api_ids(r)}
    identity_keys = {i["key"] for i in identities}
    holders = {}
    for identity in identities:
        for api in identity.get("apiIds", []):
            # A note or a set in place of an id can never be found on a page, so a models-list
            # source would read every check as a miss and mark the row "no longer listed".
            if not av.is_api_id(api.get("id")):
                errors.append(f"10: {identity['key']} lists {api.get('id')!r}, which is not an API id")
            holders.setdefault((identity["platform"], av.fold(api.get("id"))), []).append(identity["key"])
    for (platform, api_id), held_by in sorted(holders.items()):
        if len(held_by) > 1:
            errors.append(f"10: {platform} API id {api_id} is held by {', '.join(held_by)}")
    for identity in identities:
        resolves = (identity.get("ledgerId") in ledger_ids) or (identity.get("catalogModelId") in catalog)
        if identity.get("ledgerId") and identity["ledgerId"] not in ledger_ids:
            errors.append(f"10: {identity['key']} names ledger id {identity['ledgerId']} that the ledger lacks")
        if identity.get("catalogModelId") and identity["catalogModelId"] not in catalog:
            errors.append(f"10: {identity['key']} names catalog id {identity['catalogModelId']} that the catalog lacks")
        if not resolves and identity["platform"] != FIRST:
            # Platform rows stay out of the release ledger by design (D-28); they resolve to the
            # sourced lifecycle row that named them.
            resolves = any((identity["platform"], av.fold(a["id"])) in platform_rows for a in identity["apiIds"])
        if not resolves:
            errors.append(f"10: {identity['key']} resolves to neither the ledger nor the score catalog")
    if identity_keys != set(keys):
        errors.append(f"identities and rows differ: {sorted(identity_keys ^ set(keys))[:5]}")
    if status != av.derive_status(models):
        errors.append("12: status.json is not the derivation of models.json (run --status)")
    size = (target / "status.json").stat().st_size
    if size > 60 * 1024:
        errors.append(f"status.json is {size} bytes; the eager budget is 60 kB")
    return errors


# --------------------------------------------------------------------------------------- main


def monitor_history(root):
    """How many history.jsonl lines record a transition the monitor confirmed (not the seed's)."""
    path = root / "data/availability/history.jsonl"
    if not path.is_file():
        return 0
    lines = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    return sum(1 for line in lines if line.get("runIds") != ["seed", "seed"])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--seed", action="store_true")
    mode.add_argument("--run", action="store_true")
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--status", action="store_true")
    parser.add_argument("--run-id", default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--allow-mass-change", default="")
    parser.add_argument("--allow-reversal", default="")
    parser.add_argument("--sources", default="", help="comma-separated source ids to check (default: every enabled source)")
    parser.add_argument("--today", default=None, help="seed: the build date that decides passed retirement dates")
    parser.add_argument("--state-dir", default=None)
    parser.add_argument("--force-reseed", action="store_true", help="seed: rebuild even over monitor-confirmed history")
    args = parser.parse_args(argv)
    root = ROOT
    if args.check:
        if not (root / "data/availability/models.json").is_file():
            print("skipped: data/availability not built")
            return 0
        errors = check(root)
        for error in errors:
            print(error, file=sys.stderr)
        print(f"check-api-availability: {'ok' if not errors else f'{len(errors)} failures'}")
        return 1 if errors else 0
    if args.status:
        models = read_json(root / "data/availability/models.json")
        write_text(root / "data/availability/status.json", av.dump_rows_json(av.derive_status(models), "rows"))
        return 0
    if args.seed:
        confirmed = monitor_history(root)
        if confirmed and not args.force_reseed:
            # The seed rebuilds every row from the sourced history; run over data the monitor has
            # already changed, it would erase those confirmed transitions and their evidence.
            print(f"refusing to re-seed: history.jsonl holds {confirmed} transitions the monitor confirmed "
                  "(pass --force-reseed only to rebuild on purpose, then restore them by hand)", file=sys.stderr)
            return 1
        models, identities, sources = seed(root, today=args.today)
        counts = {}
        for row in models["models"]:
            counts[row["status"]] = counts.get(row["status"], 0) + 1
        print(json.dumps({"identities": len(identities), "sources": len(sources), "statuses": counts}))
        return 0
    run_id = args.run_id or f"local-{int(time.time())}"
    split = lambda value: {item.strip() for item in value.split(",") if item.strip()}
    summary = run(root, run_id=run_id, dry_run=args.dry_run, allow_mass_change=split(args.allow_mass_change),
                  allow_reversal=split(args.allow_reversal), only=split(args.sources) or None, state_dir=args.state_dir)
    report = {"runId": summary["runId"], "dryRun": summary["dryRun"], "confirmed": len(summary["confirmed"]),
              "tripped": summary["tripped"], "issues": [i["title"] for i in summary["issues"]],
              "sources": {k: ("ok" if v["ok"] else v.get("error")) for k, v in summary["results"].items()}}
    print(json.dumps(report, indent=2))
    return 1 if summary["tripped"] else 0


if __name__ == "__main__":
    sys.exit(main())
