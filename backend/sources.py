"""Fixed source mapping assembled from repository evidence, never request URLs."""

import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

DEFAULT_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_REVIEWED_RESPONSE_BYTES = 8 * 1024 * 1024
LARGE_SOURCE_URLS = frozenset({"https://www.vals.ai/benchmarks/legal_research", "https://mls-bench.com/"})


def response_limit(url, configured=None):
    if configured is None:
        return DEFAULT_RESPONSE_BYTES
    if url not in LARGE_SOURCE_URLS or type(configured) is not int or not DEFAULT_RESPONSE_BYTES <= configured <= MAX_REVIEWED_RESPONSE_BYTES:
        raise ValueError("Response-size overrides require an exact reviewed source URL and cannot exceed 8 MiB")
    return configured


def named_today(name):
    """The capture keeps the name a company had that day; the site shows today's."""
    return name.replace("SpaceXAI", "SpaceXSI")


def normalized_url(value):
    if not isinstance(value, str) or len(value) > 4096 or any(ord(char) < 32 for char in value):
        raise ValueError("Invalid source URL")
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Source requires an HTTP(S) URL without credentials")
    if parsed.port not in (None, 80, 443):
        raise ValueError("Source port is not allowed")
    host = parsed.hostname.encode("idna").decode("ascii").lower()
    port = f":{parsed.port}" if parsed.port is not None else ""
    return urlunsplit((parsed.scheme, host + port, parsed.path or "/", parsed.query, ""))


def load_sources(root: Path):
    sources = {}
    overrides_file = root / "data/live/source-overrides.json"
    overrides = json.loads(overrides_file.read_text()).get("overrides", {}) if overrides_file.is_file() else {}

    def add(kind, title, url, related_id, *, reference_role="primary", notes="", pricing_source=None):
        if not url:
            return
        historical = normalized_url(url)
        migration = overrides.get(historical)
        normalized = normalized_url(migration.get("url", historical)) if migration else historical
        if migration and not normalized.startswith("https://"):
            raise ValueError("Reviewed source migrations require HTTPS")
        key = f"{kind}-{hashlib.sha256(historical.encode()).hexdigest()[:20]}"
        source = sources.setdefault(key, {
            "id": key, "kind": kind, "name": title, "title": title,
            "url": normalized, "host": urlsplit(normalized).hostname,
            "relatedIds": [], "referenceRole": reference_role, "notes": notes,
        })
        if migration and "maxBytes" in migration:
            source["maxBytes"] = response_limit(historical, migration["maxBytes"])
        if related_id and related_id not in source["relatedIds"]:
            source["relatedIds"].append(related_id)
        if pricing_source is not None:
            source["pricingSource"] = pricing_source
            source["modelIds"] = pricing_source.get("modelIds", [])
        if migration:
            source["historicalUrl"] = historical
            source["migration"] = migration
            source["notes"] = notes + " " + migration["reason"]

    atlas = json.loads((root / "data/raw/atlas.json").read_text())
    coverage = []
    for row in atlas["benchmarks"]:
        primary = row.get("canonical_url") or row.get("evidence_url") or row.get("paper_url") or row.get("code_url") or row.get("dataset_url")
        if not primary:
            raise ValueError(f"Benchmark has no fixed source path: {row['id']}")
        add("benchmark", named_today(row["name"]), primary, row["id"],
            reference_role="canonical" if row.get("canonical_url") else "report-evidence",
            notes="Preserved catalog reference. Source authority and benchmark availability remain the original evidence classification.")
        historical = normalized_url(primary)
        migration = overrides.get(historical)
        coverage.append({
            "benchmarkId": row["id"], "name": named_today(row["name"]), "primaryUrl": normalized_url(migration.get("url", historical)) if migration else historical,
            "historicalPrimaryUrl": historical,
            "verificationStatus": row["verification_status"],
            "references": {key: row[key] for key in ["canonical_url", "evidence_url", "paper_url", "code_url", "dataset_url"] if row.get(key)},
        })
    for path in sorted((root / "data/scores").glob("*.json")):
        dataset = json.loads(path.read_text())
        for source in dataset.get("sources", []):
            add("report", source["name"], source["url"], source["id"], notes=source.get("notes", ""))
    registry = root / "data/frontier/registry.json"
    if registry.is_file():
        for model in json.loads(registry.read_text()).get("models", []):
            add("release", model["name"], model["sourceUrl"], model["id"], notes=model.get("notes", ""))
    pricing = root / "data/pricing/sources.json"
    if pricing.is_file():
        for source in json.loads(pricing.read_text()).get("sources", []):
            add("pricing", source["name"], source["url"], source["id"], notes=source.get("notes", ""), pricing_source=source)
    reviews = root / "data/reviews/epoch-reviews.json"
    if reviews.is_file():
        review_data = json.loads(reviews.read_text())
        for key, title in [("sourceCatalog", "Epoch benchmark review catalog"), ("methodology", "Epoch benchmark review methodology")]:
            if review_data.get(key):
                add("review", title, review_data[key]["url"], f"epoch-{key}",
                    reference_role="review-methodology" if key == "methodology" else "review-catalog",
                    notes="Primary review documentation. No benchmark execution or score import.")
        for source in review_data.get("reviews", []):
            add("review", f"Epoch review: {source['benchmarkName']}", source["reviewUrl"], source["id"],
                reference_role="independent-benchmark-review",
                notes="Dated reviewer finding. Fetching checks source changes; it does not automatically change a verdict or apply it to another version.")
    research = root / "data/reviews/research-sources.json"
    if research.is_file():
        # This reviewed allowlist is deliberately separate from the 190 research
        # seeds. A source fetch is not adapter activation or a measured result.
        for source in json.loads(research.read_text()).get("sources", []):
            add("research", source["name"], source["url"], source["researchRecordId"],
                reference_role="reviewed-primary-research-source", notes=source["notes"])
    entries = sorted(sources.values(), key=lambda row: (row["kind"], row["name"], row["id"]))
    encoded = json.dumps(entries, sort_keys=True, separators=(",", ":")).encode()
    return entries, coverage, hashlib.sha256(encoded).hexdigest()


def load_model_coverage(root: Path):
    models, report_urls, reports = {}, {}, {}
    for path in sorted((root / "data/scores").glob("*.json")):
        dataset = json.loads(path.read_text())
        report_urls.update({source["id"]: source["url"] for source in dataset.get("sources", [])})
        for model in dataset.get("models", []):
            previous = models.get(model["id"], {})
            models[model["id"]] = {**previous, **model, "releasedAt": model.get("releasedAt") or previous.get("releasedAt")}
        for observation in dataset.get("observations", []):
            reports.setdefault(observation["modelId"], set()).add(observation["sourceId"])
    pricing = root / "data/pricing/models.json"
    prices = {row["modelId"]: row for row in json.loads(pricing.read_text()).get("models", [])} if pricing.is_file() else {}
    result = []
    for model_id, model in sorted(models.items()):
        report_paths = [{"sourceId": source_id, "url": report_urls[source_id]} for source_id in sorted(reports.get(model_id, []))]
        result.append({
            "modelId": model_id, "name": model["name"], "provider": model["provider"],
            "releaseSourceUrl": model.get("releaseSourceUrl"), "reports": report_paths,
            "pricingSourceUrl": prices.get(model_id, {}).get("sourceUrl"),
            "priceStatus": prices.get(model_id, {}).get("priceStatus", "not-verified"),
        })
    return result


def load_availability_sources(root: Path):
    """API-docs sources for the availability monitor (data/availability/sources.json).

    They are kept out of `load_sources()` on purpose: that list is the fixed source registry, whose
    digest is committed in data/live/source-registry.json and pinned by the Pulse reference build.
    These carry their own reviewed host allowlist, and the local service only reads them; the
    committed availability data is written by the scheduled job alone.
    """
    path = root / "data/availability/sources.json"
    if not path.is_file():
        return []
    entries = []
    for source in json.loads(path.read_text()).get("sources", []):
        url = normalized_url(source["url"])
        if not url.startswith("https://"):
            raise ValueError("Availability sources require HTTPS")
        hosts = {urlsplit(url).hostname}
        for host in source.get("allowHosts", []):
            hosts.add(urlsplit(normalized_url(f"https://{host}/")).hostname)  # validates the name
        hosts = sorted(hosts)
        entries.append({
            "id": f"availability-{source['id']}", "kind": "availability", "name": f"{source['provider']} API docs · {source['id']}",
            "title": f"{source['provider']} API docs · {source['id']}", "url": url, "host": urlsplit(url).hostname,
            "relatedIds": [source["id"]], "referenceRole": source["role"], "notes": source.get("notes", ""),
            "enabled": bool(source.get("enabled")), "allowHosts": hosts, "availabilitySource": source,
        })
    return entries
