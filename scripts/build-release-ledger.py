#!/usr/bin/env python3
"""Build the model release ledger the Model releases view reads (SPEC §5.1, §7.2).

    data/frontier/registry.json         26 reviewed releases (21 dated)
    data/scores/*.json                  score identities and their import dates
    data/frontier/card-curation.json    snapshots, previews, variants, configs
    data/history/{releases,lifecycle,coverage}.json   the sourced history
    data/releases/identity-map.json     curated matches (never fuzzy)
          │
          ▼
    data/releases/ledger.json           one row per model, every dated event
    data/releases/ledger-index.json     the small index the Overview and
                                        Search everything load

A model is counted once, at its *placement*: its earliest confirmed event of
kind announcement, ga, api-availability or open-weights, or the earliest
unverified one when nothing is confirmed (D-18). The registry's 21 dates are
copied exactly and count as confirmed; a dated history record that
contradicts one stops the build, because a reviewed date never changes
silently. Availability is not read here: the site joins it at runtime by API
id (D-8), so a monitor commit never rebuilds the ledger.

Stdlib only; ``--check`` rebuilds in memory and compares bytes.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipeline_io import write_atomic  # noqa: E402
from providers import CANONICAL_PROVIDERS, canonical_provider, ledger_id, provider_slug  # noqa: E402
from score_merge import merged_scores  # noqa: E402

REGISTRY = ROOT / "data/frontier/registry.json"
CURATION = ROOT / "data/frontier/card-curation.json"
HISTORY_RELEASES = ROOT / "data/history/releases.json"
HISTORY_LIFECYCLE = ROOT / "data/history/lifecycle.json"
HISTORY_COVERAGE = ROOT / "data/history/coverage.json"
IDENTITY_MAP = ROOT / "data/releases/identity-map.json"
SCORES = ROOT / "data/scores"
OUT = ROOT / "data/releases/ledger.json"
INDEX_OUT = ROOT / "data/releases/ledger-index.json"

PLACING = ("announcement", "ga", "api-availability", "open-weights")
EVIDENCE_LIMIT = 180  # SPEC §5.1 allows up to 300
TITLE_LIMIT = 90
NOTE_LIMIT = 120
GAP_LIMIT = 100
CONFIG_RELATIONS = {"base-checkpoint-of", "reduced-safeguards-configuration-of"}
UNIT_OF_RELATION = {"dated-snapshot-of": "snapshot", "preview-of": "preview", "variant-of": "variant"}


class LedgerError(ValueError):
    """An invariant of §7.2 failed; nothing is written."""


def trim(text, limit: int = EVIDENCE_LIMIT):
    if not isinstance(text, str):
        return None
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    space = cut.rfind(" ")
    return (cut[:space] if space > limit // 2 else cut).rstrip(" ,;:") + "…"


def name_key(name: str) -> str:
    """A model name for matching: case, punctuation and qualifiers ignored.

    "GPT-5-Codex (API)" and "GPT-5-Codex" are one model; "Claude 3.5 Sonnet"
    and "Claude 3.5 Haiku" are not. Parenthetical qualifiers carry the event
    (API, preview, GA), never the model, in every batch seen.
    """
    text = unicodedata.normalize("NFKC", name).casefold()
    text = re.sub(r"\([^)]*\)", " ", text)
    return " ".join(re.findall(r"[a-z0-9.]+", text.replace("-", " ")))


def fold(api_id: str) -> str:
    return api_id.strip().casefold()


# How an API id is read. Every rule is about the id's text, so it applies the
# same way to every provider and to records added later; identity-map.json
# overrides it where a curator knows better.
API_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/@:+-]*")
# A date stamp inside an id: 2025-04-16, 20240307, 240123, 0613 or 2402, 001.
DATE_SEGMENT = re.compile(r"-(?:\d{4}-\d{2}-\d{2}|\d{8}|\d{6}|\d{4}|\d{3})(?=-|$)")
# Pointers and modes of one model: "-latest" moves between snapshots, and
# "grok-4-fast-reasoning" / "-non-reasoning" are one model's two modes.
ALIAS_TAIL = re.compile(r"-(?:latest|non-reasoning|reasoning)$")
# Tiers of one model: more compute (pro), faster serving (fast, highspeed),
# the chat-tuned pointer (chat), a discounted tier (contributor) or a longer
# context (32k). One counts as a variant only when it is released in the same
# record as its model; alone it is a model of its own (GPT-5 pro at DevDay).
VARIANT_TAIL = re.compile(r"^(?P<parent>.+?)-(?:pro|fast|highspeed|chat|contributor|\d+k)$")
# A lifecycle row about a set of ids rather than one id.
COLLECTIVE = re.compile(
    r"(?P<id>[A-Za-z0-9][A-Za-z0-9._/@:+-]*)\s*"
    r"(?:\((?:remaining\s+)?(?:snapshots?|variants?|family)\)|snapshots?|variants?)"
)


def base_key(api_id: str) -> str:
    """The model an API id serves: org prefix, config suffix, pointer tail and
    date stamps dropped. "gpt-4-32k-0613" -> "gpt-4-32k", "mistral-large-latest"
    -> "mistral-large", "thinkingmachines/Inkling-Small:peft:262144" ->
    "inkling-small"."""
    text = fold(api_id).split(":", 1)[0].rsplit("/", 1)[-1]
    text = ALIAS_TAIL.sub("", text)
    return DATE_SEGMENT.sub("", text)


def is_plain(api_id: str) -> bool:
    """An id with no date stamp: the model itself, not one of its snapshots."""
    text = ALIAS_TAIL.sub("", fold(api_id).split(":", 1)[0].rsplit("/", 1)[-1])
    return not DATE_SEGMENT.search(text)


def plain_ids(ids: list[str]) -> list[str]:
    return [api_id for api_id in ids if is_plain(api_id)]


def api_groups(api_ids: list[str]) -> dict[str, list[str]]:
    """A record's API ids by the model they serve, in the record's order."""
    groups: dict[str, list[str]] = {}
    for api_id in api_ids:
        groups.setdefault(base_key(api_id), []).append(api_id)
    return groups


def variant_parent(base: str) -> str | None:
    match = VARIANT_TAIL.match(base)
    return match["parent"] if match else None


def name_slug(name: str) -> str:
    """The text a name-only model's id is made from: qualifiers in brackets
    dropped, so "Llama 2 (7B, 13B, 70B; base and Chat)" is ledger:meta:llama-2."""
    text = " ".join(re.sub(r"\([^)]*\)", " ", name).split())
    return text or name


def top_level_parts(text: str) -> list[str]:
    """Split a record name at commas, semicolons, " / ", "and", "with" and
    " — " that sit outside brackets, so "Grok-2 (1212) and Grok-2 Vision
    (1212)" gives both names with their qualifiers."""
    parts, depth, start = [], 0, 0
    separator = re.compile(r"\s*(?:,|;|\s/\s|\s[—–-]\s|\band\b|\bwith\b)\s*")
    position = 0
    while position < len(text):
        char = text[position]
        if char == "(":
            depth += 1
        elif char == ")":
            depth = max(0, depth - 1)
        elif depth == 0:
            match = separator.match(text, position)
            if match and match.end() > position:
                parts.append(text[start:position])
                start = position = match.end()
                continue
        position += 1
    parts.append(text[start:])
    return [part.strip() for part in parts if part.strip()]


def part_names(name: str, groups: dict[str, list[str]]) -> dict[str, str]:
    """The record's own words for each model it names, when they say the same
    as the API id: "GPT-4.1, GPT-4.1 mini, GPT-4.1 nano" names gpt-4.1-mini
    "GPT-4.1 mini". A model with no matching words is named by its API id.
    Bracketed words without a digit ("(API)", "(preview)") describe the
    event, not the model, and are left out, and so is a bracketed aside
    ("GPT-5 (with GPT-5 mini, GPT-5 nano; ...)"): only a one-word qualifier
    with a digit, such as "(1212)", stays."""
    found = {}
    for base in groups:
        for part in top_level_parts(name):
            words = part.split()
            for candidate in (part, " ".join(words[1:])):
                if candidate and name_key(candidate) == name_key(base):
                    found[base] = " ".join(re.sub(r"\s*\((?![^)\s]*\d[^)\s]*\))[^)]*\)", "", candidate).split())
                    break
            if base in found:
                break
    return found


def notice_name(text: str) -> str:
    """A model name from a lifecycle notice, without the asides the notice
    adds after a comma or semicolon: "GPT-4 (0613), alias gpt-4" is
    "GPT-4 (0613)"."""
    depth = 0
    for position, char in enumerate(text):
        depth += (char == "(") - (char == ")")
        if depth == 0 and char in ",;":
            return text[:position].strip() or text
    return text


def lifecycle_ids(text: str) -> tuple[list[str], list[str], list[str]]:
    """A lifecycle row's apiId field read as (API ids, sets, unreadable).

    "speech-2.6-hd / speech-02-hd" is two ids; "gpt-audio (variants)" is a set
    named after one id; "(Llama 4 Scout - id not seen)" is no id at all.
    """
    ids, sets, unread = [], [], []
    for part in re.split(r"\s+/\s+|\s*,\s*", text.strip()):
        if API_ID.fullmatch(part):
            ids.append(part)
        elif COLLECTIVE.fullmatch(part):
            sets.append(COLLECTIVE.fullmatch(part)["id"])
        elif part:
            unread.append(part)
    return ids, sets, unread


MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def date_words(date: str) -> str:
    """"2026-07-16" -> "16 Jul 2026", the way the site prints a day."""
    parts = date.split("-")
    if len(parts) == 3:
        return f"{int(parts[2])} {MONTHS[int(parts[1]) - 1]} {parts[0]}"
    if len(parts) == 2:
        return f"{MONTHS[int(parts[1]) - 1]} {parts[0]}"
    return date


def source_of(url, title=None, kind=None, evidence=None, origin="history") -> dict:
    # Evidence and titles are cut shorter than history keeps them so the
    # ledger stays inside its 400 kB budget; data/history has the full text.
    return {
        "url": url,
        "title": trim(title, TITLE_LIMIT),
        "type": kind if kind in ("primary", "secondary") else None,
        "evidence": trim(evidence, EVIDENCE_LIMIT),
        "origin": origin,
    }


def verification_of(view) -> dict | None:
    """Who checked the date and when; the full note stays in data/history.

    A "corrected" check keeps its URL and method: the corrected date rests on
    the checker's source, not on the record's first one (D-21). Other checks
    keep only status and day, so the ledger stays inside its budget.
    """
    if not isinstance(view, dict):
        return None
    corrected = view.get("status") == "corrected"
    return {
        "status": view.get("status"),
        "url": view.get("url") if corrected else None,
        "checkedOn": view.get("checkedOn"),
        "method": view.get("method") if corrected else None,
        "note": trim(view.get("note"), NOTE_LIMIT) if corrected else None,
    }


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Ledger:
    def __init__(self) -> None:
        self.models: dict[str, dict] = {}
        self.api_owner: dict[tuple[str, str], set[str]] = defaultdict(set)
        self.name_owner: dict[tuple[str, str], set[str]] = defaultdict(set)

    def add(self, model: dict) -> dict:
        if model["id"] in self.models:
            raise LedgerError(f"duplicate ledger id {model['id']}")
        if model["provider"] not in CANONICAL_PROVIDERS:
            raise LedgerError(f"provider is not canonical: {model['provider']!r} ({model['id']})")
        self.models[model["id"]] = model
        self.index(model)
        return model

    def index(self, model: dict) -> None:
        for api_id in model["apiIds"]:
            self.api_owner[(model["provider"], fold(api_id))].add(model["id"])
        self.name_owner[(model["provider"], name_key(model["name"]))].add(model["id"])

    def add_api_ids(self, model: dict, api_ids: list[str]) -> None:
        known = {fold(item) for item in model["apiIds"]}
        for api_id in api_ids:
            if fold(api_id) not in known:
                model["apiIds"].append(api_id)
                known.add(fold(api_id))
                self.api_owner[(model["provider"], fold(api_id))].add(model["id"])

    def base_owner(self, provider: str, base: str) -> str | None:
        """The model that serves an undated id with this base, if any: the
        parent of a dated snapshot such as gpt-4-0613."""
        owners = {
            owner
            for (owner_provider, api_id), held in self.api_owner.items()
            if owner_provider == provider and is_plain(api_id) and base_key(api_id) == base
            for owner in held
        }
        if owners:
            return sorted(owners)[0]
        candidate = ledger_id(provider, base)
        return candidate if candidate in self.models else None

    def ensure(self, provider, ids, primary, unit, parent, family, name) -> str:
        model_id = ledger_id(provider, primary)
        model = self.models.get(model_id)
        if model is None:
            model = self.add(new_model(model_id, name or primary, provider, unit, parent, family=family))
            if not name:
                model["nameFromId"] = True
        self.add_api_ids(model, ids)
        return model_id

    def rename(self, model: dict, name: str) -> None:
        self.name_owner[(model["provider"], name_key(model["name"]))].discard(model["id"])
        model["name"] = name
        self.name_owner[(model["provider"], name_key(name))].add(model["id"])


def new_model(model_id, name, provider, unit="model", parent=None, family=None, card=None, identities=()) -> dict:
    return {
        "id": model_id,
        "name": name,
        "provider": provider,
        "family": family,
        "apiIds": [],
        "unit": unit,
        "parentId": parent,
        "catalog": {"modelCard": card, "scoreIdentities": list(identities)},
        "events": [],
        "placement": None,
        "announcementId": None,
        "notes": "",
    }


def event_key(event: dict) -> tuple:
    return (event["date"] or "9999", event["kind"], event["sources"][0]["url"] if event["sources"] else "")


def id_owners(ledger: Ledger, provider: str, api_ids) -> list[str]:
    return sorted(set().union(*(ledger.api_owner.get((provider, fold(i)), set()) for i in api_ids)))


def name_owners(ledger: Ledger, provider: str, name: str, api_ids) -> list[str]:
    """Models named the same as a record (or one model a record names).

    A name match never joins two different API ids: "GPT-4o" and "GPT-4o
    (2024-08-06 snapshot)" share a name, not a model. A model with no API ids
    yet (a paper, a Model Card) can be joined by name.
    """
    record_ids = {fold(api_id) for api_id in api_ids}
    return sorted(
        owner
        for owner in ledger.name_owner.get((provider, name_key(name)), set())
        if not record_ids
        or not ledger.models[owner]["apiIds"]
        or record_ids & {fold(api_id) for api_id in ledger.models[owner]["apiIds"]}
    )


def match_single(ledger: Ledger, provider: str, record: dict) -> list[str]:
    """Models a record about one model joins: by API id, then by name."""
    return id_owners(ledger, provider, record["apiIds"]) or name_owners(ledger, provider, record["model"], record["apiIds"])


def on_other_platform(record: dict, third_party: set) -> bool:
    """A record about availability on another company's platform (D-28).

    Its ids are the platform's ("ZHIPU/GLM-5" on Alibaba's Qwen AI platform),
    not the maker's, so they never become a model's API ids: the availability
    join reads the maker's own ids only. It joins the model it names, or
    makes a name-only model when nothing matches.
    """
    return (
        str(record.get("platform") or "").startswith("third-party")
        or record.get("useAsRelease") is False
        or f"{record['provider']}|{record['model']}|{record['date']}" in third_party
    )


def classify(ledger: Ledger, provider: str, base: str, ids: list[str], record, made: dict,
             name=None, co_released=True) -> str:
    """A model for an API id group no model holds yet.

    Inside a record that names several models, where the record itself shows
    the ids were released together: dated ids whose undated model is known
    are a snapshot of it (gpt-4-0613 beside GPT-4), and a tier released with
    its model is a variant of it (sora-2-pro beside sora-2). A lone id is
    always a model of its own: Mistral's "mistral-large-2407" is Mistral
    Large 2, a new model, not a snapshot of the 2402 one.
    """
    family = record.get("family") if record else None
    # "-preview" and "-exp" ids are previews by the provider's own naming
    # (gemini-1.5-pro-exp-0801), whatever record or notice brought them in.
    preview = bool(record and record["kind"] == "preview") or bool(re.search(r"-(?:preview|exp)$", base))
    unit = "preview" if preview else "model"
    if not co_released:
        return ledger.ensure(provider, ids, ids[0], unit, None, family, name)
    named = [api_id for api_id in plain_ids(ids) if not ALIAS_TAIL.search(fold(api_id))]
    primary = named[0] if named else ids[0]
    if not plain_ids(ids):
        parent = ledger.base_owner(provider, base)
        if parent:
            # A snapshot is named by its API id, the way providers list it.
            return ledger.ensure(provider, ids, primary, "snapshot", parent, family, None)
    parent = made.get(variant_parent(base))
    if parent:
        held = ledger.models[parent]
        if held["unit"] == "snapshot" and held["parentId"]:
            parent = held["parentId"]  # a tier of a snapshot is a tier of its model
        return ledger.ensure(provider, ids, primary, "variant", parent, family, name)
    return ledger.ensure(provider, ids, primary, unit, None, family, name)


def add_history_event(model: dict, record: dict, third_party: set, api_ids) -> None:
    provider = record["provider"]
    on_platform = f"{provider}|{record['model']}|{record['date']}" in third_party
    kind = record["kind"] if record.get("useAsRelease", True) and not on_platform else "other"
    event = {
        "kind": kind,
        "date": record["date"],
        "precision": record["precision"],
        "check": record["check"],
        "sources": [source_of(record.get("sourceUrl"), record.get("sourceTitle"), record.get("sourceType"),
                              record.get("evidence"), "history")],
        "verification": verification_of(record.get("verification")),
        "batch": record["batch"],
    }
    check_url = (event["verification"] or {}).get("url")
    if check_url and check_url != record.get("sourceUrl"):
        # A corrected date: the checker's source is the one that supports
        # it, so it comes first (it also names the announcement, D-18); the
        # record's own source follows with its quote, which may give the
        # date before correction.
        event["sources"].insert(0, source_of(check_url, None, None,
                                             "Source the independent second check used for this date.", "history"))
        original = ((record.get("extra") or {}).get("original") or {}).get("date")
        if original and original != record["date"]:
            event["note"] = (f"Corrected by the second check; the first source gave {date_words(original)}, "
                             f"which its quote still shows")
    if api_ids:
        # The record named several models; these are the ids this one holds.
        event["apiIds"] = list(api_ids)
    if record.get("dateBasis") == "verifier-found":
        event["dateBasis"] = "verifier-found"
    if kind == "other" and record["kind"] != "other":
        event["note"] = "Availability on a third-party platform; not the maker's own release"
    if record.get("checkReason") and record["check"] != "confirmed":
        event["checkReason"] = record["checkReason"]
    # One event per (kind, date): a second source for the same day joins the
    # first rather than adding a duplicate.
    twin = next((e for e in model["events"] if e["kind"] == kind and e["date"] == event["date"]
                 and e["date"] is not None and e["check"] == event["check"]), None)
    if twin:
        if all(s["url"] != event["sources"][0]["url"] for s in twin["sources"]):
            twin["sources"].append(event["sources"][0])
        if api_ids and "apiIds" in twin:
            twin["apiIds"] += [i for i in api_ids if i not in twin["apiIds"]]
        return
    model["events"].append(event)


def build(inputs: dict) -> dict:
    registry = inputs["registry"]
    curation = inputs["curation"]
    scores = inputs["scores"]
    history = inputs["releases"]
    lifecycle = inputs["lifecycle"]
    coverage = inputs["coverage"]
    identity = inputs["identityMap"]
    ledger = Ledger()
    notes: list[str] = []

    # ------------------------------------------------ configurations fold away
    parent_of: dict[str, tuple[str, str]] = {}
    for link in curation.get("lineage", []):
        if link["relation"] in CONFIG_RELATIONS:
            parent_of[link["from"]] = (link["to"], link["relation"])
    for entry in registry["models"]:
        if entry["id"] in entry["scoreModelIds"]:
            for score_id in entry["scoreModelIds"]:
                if score_id != entry["id"]:
                    parent_of[score_id] = (entry["id"], "harness-configuration-of")
    unit_of = {
        link["from"]: (UNIT_OF_RELATION[link["relation"]], link["to"])
        for link in curation.get("lineage", [])
        if link["relation"] in UNIT_OF_RELATION
    }
    configs_of: dict[str, list[str]] = defaultdict(list)
    for config, (parent, _) in sorted(parent_of.items()):
        configs_of[parent].append(config)

    score_models = {model["id"]: model for model in scores["models"]}
    sources_by_file = defaultdict(list)
    for source in scores["sources"]:
        sources_by_file[source["file"]].append(source)
    observed = defaultdict(set)
    for observation in scores["observations"]:
        observed[observation["modelId"]].add(observation["sourceId"])
    source_by_id = {source["id"]: source for source in scores["sources"]}
    catalog_api = identity.get("catalogApiIds", {})

    # ----------------------------------------------------- registry releases
    covered = set()
    for entry in registry["models"]:
        provider = canonical_provider(entry["provider"])
        unit, parent = unit_of.get(entry["id"], ("model", None))
        identities = [*entry["scoreModelIds"], *configs_of.get(entry["id"], [])]
        model = new_model(entry["id"], entry["name"], provider, unit, parent, card=entry["id"], identities=dict.fromkeys(identities))
        ledger.add(model)
        ledger.add_api_ids(model, catalog_api.get(entry["id"], []))
        covered.update(entry["scoreModelIds"])
        covered.add(entry["id"])
        if entry.get("releasedAt"):
            model["events"].append({
                "kind": "announcement",
                "date": entry["releasedAt"],
                "precision": "day",
                "check": "confirmed",
                "sources": [source_of(entry.get("releaseDateSourceUrl"), entry.get("sourceTitle"), "primary",
                                      "Reviewed release day in the UniBench release registry.", "registry")],
                "verification": {"status": "reviewed", "url": entry.get("releaseDateSourceUrl"),
                                 "checkedOn": (entry.get("verifiedAt") or "")[:10] or None,
                                 "method": "registry review", "note": None},
                "batch": None,
                "registry": True,
            })
        elif entry["id"] in identity.get("registryConflicts", {}):
            # A null registry date with a recorded disagreement (Mistral
            # Medium 3.5): one rejected event carrying the sources' labels.
            conflict = identity["registryConflicts"][entry["id"]]
            model["events"].append({
                "kind": "announcement",
                "date": None,
                "precision": None,
                "check": "rejected",
                "sources": [source_of(entry.get("sourceUrl"), entry.get("sourceTitle"), "primary", conflict["labels"], "registry")],
                "verification": None,
                "batch": None,
                "labels": conflict["labelList"],
            })
            model["notes"] = trim(entry.get("notes"), 400) or ""
        elif entry.get("notes"):
            model["notes"] = trim(entry["notes"], 400)

    # -------------------------------------------------- score identities
    for score_id in sorted(score_models):
        if score_id in covered or score_id in parent_of:
            continue
        score = score_models[score_id]
        unit, parent = unit_of.get(score_id, ("model", None))
        identities = [score_id, *configs_of.get(score_id, [])]
        model = new_model(score_id, score["name"], canonical_provider(score["provider"]) or score["provider"], unit, parent,
                          card=score_id, identities=identities)
        ledger.add(model)
        ledger.add_api_ids(model, catalog_api.get(score_id, []))
        if score.get("releasedAt"):
            url = score.get("releaseSourceUrl")
            title = None
            if not url:
                # The report that carried the date: a source of the same file,
                # published that day, with this model's observations.
                for source in sources_by_file.get(score["releasedAtFile"], []):
                    if source.get("publishedAt") == score["releasedAt"] and source["id"] in observed[score_id]:
                        url, title = source["url"], source.get("name")
                        break
            if url:
                model["events"].append({
                    "kind": "announcement",
                    "date": score["releasedAt"],
                    "precision": "day",
                    "check": "unverified",
                    "sources": [source_of(url, title, "primary", "Release date recorded with an imported score report; not independently checked.", "score-import")],
                    "verification": None,
                    "batch": None,
                })
            else:
                notes.append(f"{score_id}: score-import date {score['releasedAt']} has no source URL; not drawn")
    for config in parent_of:
        if config not in score_models and config not in covered:
            notes.append(f"{config}: configuration with no score identity")

    # ----------------------------------------------------- history releases
    names_map = identity.get("names", {})
    third_party = set(identity.get("thirdPartyRecords", []))
    for record in history["releases"]:
        provider = record["provider"]
        if provider not in CANONICAL_PROVIDERS:
            raise LedgerError(f"provider is not canonical: {provider!r} ({record['ref']})")
        elsewhere = on_other_platform(record, third_party)
        groups = api_groups(record["apiIds"])
        split = len(groups) > 1
        # (model id, the API ids this event speaks for) per target.
        placed: list[tuple[str, list[str]]] = []
        mapped = names_map.get(f"{provider}|{record['model']}")
        explicit = []
        if mapped is not None:
            for item in mapped:
                target, name = (item, record["model"]) if isinstance(item, str) else (item["id"], item["name"])
                if target not in ledger.models:
                    if not target.startswith("ledger:"):
                        continue
                    # identity-map may name a ledger model the history creates
                    # here: a record naming several models with no API ids.
                    ledger.add(new_model(target, name, provider, family=record.get("family")))
                explicit.append(target)
        elif record.get("uniBenchIds"):
            explicit = [uid for uid in record["uniBenchIds"] if uid in ledger.models]
        if explicit:
            placed = [(target, []) for target in explicit]
            # Curated targets take the event. An API id group they do not
            # hold becomes a model only when it is a variant of one of them
            # ("gpt-5.5-pro" beside GPT-5.5); anything else is noted, never
            # given to a curated model.
            held = {base_key(api_id): target for target in explicit for api_id in ledger.models[target]["apiIds"]}
            names = part_names(record["model"], groups)
            for base, ids in groups.items():
                if base in held or any(ledger.api_owner.get((provider, fold(i)), set()) & set(explicit) for i in ids):
                    continue
                owners = set().union(*(ledger.api_owner.get((provider, fold(i)), set()) for i in ids))
                if variant_parent(base) in held and not owners:
                    target = classify(ledger, provider, base, ids, record, held, name=names.get(base))
                    placed.append((target, ids))
                elif variant_parent(base) in held:
                    placed.extend((owner, ids) for owner in sorted(owners))
                else:
                    notes.append(f"{record['ref']}: API ids {', '.join(ids)} not attached (curated targets)")
        elif not split:
            placed = [(target, record["apiIds"]) for target in match_single(ledger, provider, record)]
            if not placed:
                ids = record["apiIds"]
                if ids and not elsewhere:
                    base = next(iter(groups))
                    target = classify(ledger, provider, base, ids, record, {}, name=record["model"], co_released=False)
                else:
                    target = ledger_id(provider, name_slug(record["model"]))
                    if target not in ledger.models:
                        unit = "preview" if record["kind"] == "preview" else "model"
                        ledger.add(new_model(target, record["model"], provider, unit, family=record.get("family")))
                placed = [(target, ids)]
        else:
            # A record that names several models (DevDay 2025: GPT-5 pro,
            # gpt-realtime-mini, gpt-image-1-mini, Sora 2) gives each API id
            # group its own model: a model is counted once (D-18), and one
            # model never holds another's ids.
            names = part_names(record["model"], groups)
            made: dict[str, str] = {}
            # A tier released with its model ("sora-2-pro" beside "sora-2")
            # waits for the model, so it can name it as its parent.
            ordered = sorted(groups.items(), key=lambda pair: variant_parent(pair[0]) in groups)
            for base, ids in ordered:
                # The model that holds these ids, else the one the record's
                # own words (or the id read as a name) name: "GLM-5 / GLM-5.1"
                # joins the GLM-5 and GLM-5.1 already known, never a second
                # GLM-5 (a model is counted once, D-18).
                # Only an undated id is matched by name: a dated one
                # ("grok-2-1212" beside "Grok-2 (1212)") is a snapshot, which
                # classify() hangs under its model.
                owners = id_owners(ledger, provider, ids) or (
                    name_owners(ledger, provider, names.get(base) or base, ids) if plain_ids(ids) else [])
                if owners:
                    for owner in owners:
                        placed.append((owner, ids))
                    made[base] = owners[0]
                    continue
                if elsewhere:
                    # Another platform's listing of a model nobody else names:
                    # a name-only model, without the platform's ids.
                    target = ledger_id(provider, name_slug(names.get(base) or base))
                    if target not in ledger.models:
                        ledger.add(new_model(target, names.get(base) or base, provider, family=record.get("family")))
                    made[base] = target
                    placed.append((target, ids))
                    continue
                target = classify(ledger, provider, base, ids, record, made, name=names.get(base))
                made[base] = target
                placed.append((target, ids))

        for target, ids in placed:
            model = ledger.models[target]
            if (model["catalog"]["modelCard"] is None and ids and not elsewhere
                    and sum(other is ids for _, other in placed) == 1):
                # Only a model the history itself defines takes API ids; a
                # catalog model's ids are curated (identity-map).
                ledger.add_api_ids(model, ids)
            if not split and not elsewhere and model.pop("nameFromId", False) and not explicit:
                # A model first met in a record naming several models was
                # named by its API id; a record about it alone names it.
                ledger.rename(model, record["model"])
            if model["family"] is None:
                model["family"] = record.get("family")
            add_history_event(model, record, third_party, ids if split else None)

    # --------------------------------------- history vs registry disagreement
    for model in ledger.models.values():
        registry_events = [e for e in model["events"] if e.get("registry")]
        for reg in registry_events:
            for event in model["events"]:
                if event is reg or event.get("registry") or event["check"] != "confirmed":
                    continue
                if event["kind"] == reg["kind"] and event["date"] != reg["date"] and event["precision"] == "day":
                    raise LedgerError(
                        f"{model['id']}: confirmed history {event['kind']} {event['date']} contradicts the "
                        f"registry date {reg['date']}; a reviewed date never changes silently"
                    )
                if event["date"] == reg["date"] and event["kind"] == reg["kind"]:
                    for source in event["sources"]:
                        if all(s["url"] != source["url"] for s in reg["sources"]):
                            reg["sources"].append(source)
                    event["merged"] = True
        model["events"] = [e for e in model["events"] if not e.pop("merged", False)]

    # ---------------------------------------------- lifecycle-only identities
    for row in lifecycle["lifecycle"]:
        if row["platform"] != "first-party-api" or not row.get("apiId"):
            # Third-party platform rows speak for the platform (D-28); a row
            # with no API id can never be joined. Neither becomes a model.
            continue
        provider = row["provider"]
        ids, collective, unparsed = lifecycle_ids(row["apiId"])
        # A row about a set ("gpt-4o-search-preview (snapshots)", "gpt-audio
        # (variants)") or a placeholder ("(Llama 4 Scout - id not seen)")
        # names no API id a provider serves, so it never becomes a model or
        # an API id: the availability join needs real ids.
        for text in [*collective, *unparsed]:
            if not (text in collective and ledger.api_owner.get((provider, fold(text)))):
                notes.append(f"lifecycle {provider} {row['apiId']!r}: names no single API id; not a model")
        if len(ids) == 1:
            for owner in ledger.api_owner.get((provider, fold(ids[0])), set()):
                if ledger.models[owner].pop("nameFromId", False):
                    # Named by its API id so far; the provider's notice names it.
                    ledger.rename(ledger.models[owner], notice_name(row["model"]))
                    ledger.models[owner]["nameFromNotice"] = True
        fresh = [api_id for api_id in ids if not ledger.api_owner.get((provider, fold(api_id)))]
        for api_id in fresh:
            base = base_key(api_id)
            # A notice retires ids; it never announces a model. A dated id
            # whose undated model is known (gpt-4o-2024-11-20 beside gpt-4o,
            # gemini-1.5-flash-001 beside gemini-1.5-flash) is a snapshot of
            # it, so the model is still counted once (D-18).
            snapshot = not is_plain(api_id) and ledger.base_owner(provider, base) is not None
            known = set(ledger.models)
            target = classify(ledger, provider, base, [api_id], None, {},
                              name=None if snapshot or len(ids) != 1 else notice_name(row["model"]), co_released=snapshot)
            model = ledger.models[target]
            if not model["events"] and not model["notes"]:
                model["notes"] = "Known from an API lifecycle notice; no release record found."
            if target not in known and not snapshot and len(ids) == 1:
                model["nameFromNotice"] = True

    # A notice often names several ids with one model name ("Claude 1" for
    # claude-1.1, claude-1.2 and claude-1.3). Two rows that read the same
    # cannot be told apart, so a name taken from a notice that another model
    # of the provider also holds carries its API id: "Claude 1 (claude-1.2)".
    # Names are compared as printed: "GPT-3.5 Turbo (0125)" already differs.
    by_name: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for model in ledger.models.values():
        by_name[(model["provider"], " ".join(model["name"].casefold().split()))].append(model)
    for same in by_name.values():
        if len(same) > 1:
            for model in same:
                if model.get("nameFromNotice") and model["apiIds"]:
                    ledger.rename(model, f"{model['name']} ({model['apiIds'][0]})")

    # A history model is a preview only while all it has is previews: one
    # first met in a preview and later released (Gemini 2.5 Flash-Lite) is a
    # model, unless its own API id says preview.
    for model in ledger.models.values():
        if (model["catalog"]["modelCard"] is None and model["unit"] == "preview"
                and any(event["kind"] in PLACING for event in model["events"])
                and not any(re.search(r"-(?:preview|exp)$", base_key(api_id)) for api_id in model["apiIds"])):
            model["unit"] = "model"

    # ---------------------------------------------------- units from the map
    for model_id, override in identity.get("units", {}).items():
        if model_id in ledger.models:
            model = ledger.models[model_id]
            model["unit"] = override.get("unit", model["unit"])
            model["parentId"] = override.get("parentId", model["parentId"])

    # ------------------------------------------------------------- placement
    for model in ledger.models.values():
        model["events"].sort(key=event_key)
        for event in model["events"]:
            event.pop("registry", None)
            if event["check"] in ("confirmed", "unverified") and event["date"] and not (event["sources"] and event["sources"][0]["url"]):
                raise LedgerError(f"{model['id']}: dated event {event['date']} has no source URL")
        placement = None
        for check in ("confirmed", "unverified"):
            candidates = [(i, e) for i, e in enumerate(model["events"])
                          if e["kind"] in PLACING and e["check"] == check and e["date"]]
            if candidates:
                index, event = min(candidates, key=lambda pair: (pair[1]["date"], pair[0]))
                placement = {"eventIndex": index, "check": check}
                model["announcementId"] = f"{model['provider']}|{event['date']}|{event['sources'][0]['url']}"
                break
        model["placement"] = placement
        if model["unit"] not in ("model", "preview", "snapshot", "variant"):
            raise LedgerError(f"{model['id']}: a configuration became a model")
    for config in parent_of:
        if config in ledger.models:
            raise LedgerError(f"{config}: a configuration became a model")

    # -------------------------------------------------------------- coverage
    per_provider = {}
    for provider in CANONICAL_PROVIDERS:
        surveyed = coverage.get("providers", {}).get(provider)
        rows = [m for m in ledger.models.values() if m["provider"] == provider]
        tally = {state: 0 for state in DATE_STATES}
        for model in rows:
            tally[date_state(model)] += 1
        per_provider[provider] = {
            "surveyedFrom": surveyed["surveyedFrom"] if surveyed else None,
            "surveyedThrough": surveyed["surveyedThrough"] if surveyed else None,
            "batch": surveyed["batch"] if surveyed else None,
            # The first words of each gap the batch recorded; coverage.json
            # in data/history keeps the full sentences.
            "gaps": [trim(gap, GAP_LIMIT) for gap in (surveyed or {}).get("gaps", [])],
            "models": len(rows),
            **tally,
        }

    def placement_date(model):
        if not model["placement"]:
            return "9999"
        return model["events"][model["placement"]["eventIndex"]]["date"]

    models = sorted(ledger.models.values(), key=lambda m: (placement_date(m), m["provider"], m["name"], m["id"]))
    return {"models": [prune(model) for model in models], "coverage": per_provider, "notes": notes}


# How a model's date reads in counts and tables (D-21). "unplaced" is a model
# with a dated event that never places a release (a paper, a preview while
# previews are off, a third-party listing): it has a date, just not a release
# date, so it is never "No date found".
DATE_STATES = ("confirmed", "unverified", "rejected", "unplaced", "undated")


def date_state(model: dict) -> str:
    if model["placement"]:
        return model["placement"]["check"]
    if any(event["check"] == "rejected" for event in model["events"]):
        return "rejected"
    if any(event["date"] and event["check"] in ("confirmed", "unverified") for event in model["events"]):
        return "unplaced"
    return "undated"


def prune(model: dict) -> dict:
    """Drop empty optional fields and values the reader can rebuild, so the
    ledger fits its budget. decodeLedger() in src/lib/releases.ts puts back
    what §5.1 lists: a source's origin when it is "history", the model's
    announcementId (provider|placement date|first source URL, D-18) and
    empty notes."""
    model.pop("nameFromId", None)
    model.pop("nameFromNotice", None)
    model.pop("announcementId", None)
    if not model["notes"]:
        model.pop("notes")
    for event in model["events"]:
        event.pop("batch", None)
        for key in ("verification", "dateBasis", "note", "checkReason", "labels", "apiIds"):
            if key in event and event[key] in (None, [], ""):
                event.pop(key)
        for source in event["sources"]:
            for key in ("title", "type", "evidence"):
                if source.get(key) is None:
                    source.pop(key, None)
            if source.get("origin") == "history":
                source.pop("origin")
        if event.get("verification"):
            event["verification"] = {k: v for k, v in event["verification"].items() if v is not None}
            if (event["verification"].get("url") == event["sources"][0].get("url")
                    and event["verification"].get("status") != "corrected"):
                event["verification"].pop("url")
    return model


def load_inputs(paths: dict[str, Path] | None = None) -> tuple[dict, list[dict]]:
    paths = paths or {
        "registry": REGISTRY, "curation": CURATION, "releases": HISTORY_RELEASES,
        "lifecycle": HISTORY_LIFECYCLE, "coverage": HISTORY_COVERAGE, "identityMap": IDENTITY_MAP,
    }
    inputs = {}
    for key, path in paths.items():
        if path.exists():
            inputs[key] = json.loads(path.read_text(encoding="utf-8"))
        elif key == "releases":
            # History not imported yet: the ledger is the registry and scores.
            inputs[key] = {"importedAt": None, "releases": []}
        elif key == "lifecycle":
            inputs[key] = {"importedAt": None, "lifecycle": []}
        elif key == "coverage":
            inputs[key] = {"importedAt": None, "providers": {}}
        elif key == "identityMap":
            inputs[key] = {}
        else:
            raise LedgerError(f"missing input {path}")
    inputs["scores"] = merged_scores(paths.get("scores", SCORES))
    files = [path for path in paths.values() if path.exists()] + sorted(Path(paths.get("scores", SCORES)).glob("*.json"))
    listing = [{"file": path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else path.name, "sha256": sha256(path)} for path in files]
    return inputs, listing


def built_at(inputs: dict) -> str | None:
    dates = [
        inputs["registry"].get("verifiedAt"),
        inputs["releases"].get("importedAt"),
        inputs["identityMap"].get("curatedOn"),
        *(source.get("retrievedAt") for source in inputs["scores"]["sources"]),
    ]
    days = [d[:10] for d in dates if isinstance(d, str) and re.match(r"\d{4}-\d{2}-\d{2}", d)]
    return max(days) if days else None


def index_of(ledger: dict) -> dict:
    """The small index: one row per model, no events (SPEC §5.1)."""
    # counts: the default unit of the Model releases view (D-18: models,
    # previews, snapshots and variants off), so a "confirmed releases" figure
    # from the index matches the view's own. countsAllUnits adds the rest.
    counts = {state: 0 for state in DATE_STATES}
    counts_all = {state: 0 for state in DATE_STATES}
    rows = []
    for model in ledger["models"]:
        placement = model["placement"]
        event = model["events"][placement["eventIndex"]] if placement else None
        counts_all[date_state(model)] += 1
        if model["unit"] == "model":
            counts[date_state(model)] += 1
        provider = PROVIDER_INDEX[model["provider"]]
        prefix = f"ledger:{provider_slug(model['provider'])}:"
        rows.append([
            # "~" stands for the provider's "ledger:<slug>:" prefix.
            "~" + model["id"][len(prefix):] if model["id"].startswith(prefix) else model["id"],
            model["name"],
            provider,
            # 1: the one API id is the id itself ("~gpt-4.1-mini").
            1 if model["id"].startswith(prefix) and model["apiIds"] == [model["id"][len(prefix):]] else model["apiIds"],
            event["date"] if event else None,
            {"confirmed": 1, "unverified": 0}[placement["check"]] if placement else None,
            # 1: the Model Card id is the ledger id; 0: no Model Card.
            1 if model["catalog"]["modelCard"] == model["id"] else model["catalog"]["modelCard"] or 0,
        ])
    return {
        "builtAt": ledger["builtAt"],
        "counts": counts,
        "countsAllUnits": counts_all,
        # Rows are arrays in this field order, with short codes, so the index
        # the Overview and Search everything load stays under 40 kB:
        #   id             a leading "~" stands for "ledger:<provider slug>:"
        #   provider       an index into providers
        #   apiIds         1 when the only API id is the id after "~"
        #   placementCheck 1 confirmed, 0 unverified, null not placed
        #   modelCard      1 the same as id, 0 none, else the Model Card id
        # decodeLedgerIndex() in src/lib/releases.ts turns them back into
        # {id, name, provider, apiIds, placementDate, placementCheck, modelCard}.
        "fields": ["id", "name", "provider", "apiIds", "placementDate", "placementCheck", "modelCard"],
        "providers": list(CANONICAL_PROVIDERS),
        "providerSlugs": [provider_slug(name) for name in CANONICAL_PROVIDERS],
        "entries": rows,
    }


PROVIDER_INDEX = {name: index for index, name in enumerate(CANONICAL_PROVIDERS)}


def dump(document: dict, list_keys: tuple[str, ...], indent: str = "    ") -> bytes:
    lines = ["{"]
    keys = list(document)
    for position, key in enumerate(keys):
        value = document[key]
        comma = "," if position < len(keys) - 1 else ""
        if key in list_keys and isinstance(value, (list, dict)) and value:
            items = list(value.items()) if isinstance(value, dict) else list(enumerate(value))
            opener, closer = ("{", "}") if isinstance(value, dict) else ("[", "]")
            lines.append(f"  {json.dumps(key)}: {opener}")
            for index, (item_key, item) in enumerate(items):
                tail = "," if index < len(items) - 1 else ""
                prefix = f"{json.dumps(item_key, ensure_ascii=False)}:" if isinstance(value, dict) else ""
                lines.append(indent + prefix + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + tail)
            lines.append(f"  {closer}{comma}")
        else:
            lines.append(f"  {json.dumps(key)}: " + json.dumps(value, ensure_ascii=False, separators=(",", ":")) + comma)
    lines.append("}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def generate(paths: dict[str, Path] | None = None) -> dict[Path, bytes]:
    inputs, listing = load_inputs(paths)
    result = build(inputs)
    ledger = {
        "schemaVersion": 1,
        "builtAt": built_at(inputs),
        "historyImportedAt": inputs["releases"].get("importedAt"),
        "inputs": listing,
        "coverage": result["coverage"],
        "notes": result["notes"],
        "models": result["models"],
    }
    check_registry(inputs["registry"], ledger)
    return {
        OUT: dump(ledger, ("inputs", "coverage", "models")),
        INDEX_OUT: dump(index_of(ledger), ("entries",), indent=""),
    }


def check_registry(registry: dict, ledger: dict) -> None:
    """The 21 reviewed registry dates survive exactly, confirmed and placed."""
    by_id = {model["id"]: model for model in ledger["models"]}
    for entry in registry["models"]:
        if not entry.get("releasedAt"):
            continue
        model = by_id.get(entry["id"])
        events = [e for e in (model or {}).get("events", []) if e["sources"][0].get("origin") == "registry"]
        if not events or events[0]["date"] != entry["releasedAt"] or events[0]["check"] != "confirmed":
            raise LedgerError(f"registry date changed for {entry['id']}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    try:
        outputs = generate()
    except LedgerError as error:
        print(f"build-release-ledger: {error}", file=sys.stderr)
        return 1
    if args.write:
        for path, content in outputs.items():
            write_atomic(path, content)
        print("build-release-ledger: wrote " + ", ".join(p.relative_to(ROOT).as_posix() for p in outputs))
        return 0
    stale = [p.relative_to(ROOT).as_posix() for p, content in outputs.items() if not p.exists() or p.read_bytes() != content]
    if stale:
        print(f"build-release-ledger --check: out of date: {', '.join(stale)}", file=sys.stderr)
        return 1
    print("build-release-ledger --check: clean")
    return 0


if __name__ == "__main__":
    sys.exit(main())
