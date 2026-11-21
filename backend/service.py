"""Loopback HTTP service, fixed-source refresh jobs and opt-in monitoring."""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import shutil
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

from .fetcher import retrieve
from .advisory import AdvisoryEvidenceUnavailable
from .sources import DEFAULT_RESPONSE_BYTES, MAX_REVIEWED_RESPONSE_BYTES, load_availability_sources, load_model_coverage, load_sources, normalized_url
from scripts.pipeline_io import write_atomic as atomic_write

ROOT = Path(__file__).resolve().parents[1]
MAX_CACHE_BYTES = 256 * 1024 * 1024
DISK_RESERVE_BYTES = 32 * 1024 * 1024
PRICE_MAX_AGE_SECONDS = 24 * 60 * 60
AVAILABILITY_STALE_SECONDS = 48 * 60 * 60
# The five current states of a registered source; status() partitions every source over them.
SOURCE_STATES = ("pending", "checking", "unchanged", "changed", "error")


class LocalHTTPServer(ThreadingHTTPServer):
    # A page loads fonts, split bundles and API state concurrently. The stdlib
    # backlog of five can reset local connections before a handler is created.
    request_queue_size = 128
    daemon_threads = True

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(30)
        return connection, address


def now():
    return datetime.now(timezone.utc).isoformat()


def failed_check(freshness):
    """A rate's freshness without the age-only `reason`, for a check that ran and failed. The
    reason belongs to the age check alone; carried into a source or billing-condition failure it
    would tell readers the rate is merely old when its source failed."""
    return {key: value for key, value in freshness.items() if key != "reason"}


# Commit a range of SSE cursors before publishing any of its events.
# After an interrupted job unused IDs can be skipped safely.
EVENT_CURSOR_BLOCK = 256


class SourceService:
    def __init__(self, root=ROOT, cache=None, fetch=retrieve, workers=6):
        self.root = Path(root)
        self.cache = Path(cache) if cache else self.root / ".unibench-cache/live-sources"
        self.sources, self.coverage, self.registry_version = load_sources(self.root)
        self.model_coverage = load_model_coverage(self.root)
        self.by_id = {source["id"]: source for source in self.sources}
        from .pricing import condition_sources
        self.pricing_dependencies = {source["id"]: condition_sources(source["pricingSource"])
                                     for source in self.sources if source.get("pricingSource")}
        self.allowed_hosts = {source["host"] for source in self.sources}
        for dependencies in self.pricing_dependencies.values():
            for dependency in dependencies:
                if not dependency["id"] or any(character not in "abcdefghijklmnopqrstuvwxyz0123456789-" for character in dependency["id"]):
                    raise ValueError("Invalid fixed pricing-condition source identity")
                self.allowed_hosts.add(urlsplit(normalized_url(dependency["url"])).hostname)
        self.allowed_hosts |= {"www." + host for host in self.allowed_hosts if not host.startswith("www.")}
        self.allowed_hosts |= {host[4:] for host in self.allowed_hosts if host.startswith("www.")}
        # API-docs sources for availability live beside the fixed registry, not in it: the
        # registry digest is pinned, and these have their own reviewed host allowlists.
        self.availability_sources = load_availability_sources(self.root)
        for source in self.availability_sources:
            self.by_id[source["id"]] = source
        self.fetch = fetch
        self.workers = max(1, min(workers, 8))
        self.lock = threading.RLock()
        self.condition = threading.Condition(self.lock)
        self.stop_event = threading.Event()
        self.events = []
        self.event_id = 0
        self.reserved_event_id = 0
        self.event_stream_error = None
        self.states = {}
        snapshots = self.cache / "snapshots"
        self.cache_bytes = sum(path.stat().st_size for path in snapshots.glob("*.body") if path.is_file())
        self.refresh = {"running": False, "queued": 0, "completed": 0, "total": 0, "jobId": None}
        self.monitor = {"enabled": False, "intervalSeconds": 900, "nextRunAt": None, "sourceIds": []}
        self.load_state()
        self.scheduler = threading.Thread(target=self.schedule, daemon=True)
        self.scheduler.start()

    def load_state(self):
        path = self.cache / "state.json"
        if path.is_file() and path.stat().st_size <= 8 * 1024 * 1024:
            try:
                saved = json.loads(path.read_text())
                if not isinstance(saved, dict) or not isinstance(saved.get("states", {}), dict):
                    raise ValueError("Invalid cached source state")
                previous_event_id = saved.get("lastEventId", 0)
                self.event_id = previous_event_id if type(previous_event_id) is int and previous_event_id >= 0 else 0
                reserved = saved.get("reservedEventId", self.event_id)
                if type(reserved) is int and self.event_id <= reserved <= self.event_id + EVENT_CURSOR_BLOCK:
                    self.event_id = reserved
                if "reservedEventId" not in saved and self.event_id:
                    # The previous format checkpointed a completed job just
                    # before publishing its final event.
                    self.event_id += 1
                self.reserved_event_id = self.event_id
                fields = {"status", "checkedAt", "lastCheckedAt", "lastSuccessAt", "sha256", "bytes", "contentType", "finalUrl", "httpStatus", "firstCheck", "contentChanged", "changeCount", "error", "lastChangedAt", "pricingStatus", "pricingError"}
                self.states = {key: {field: item for field, item in value.items() if field in fields} for key, value in saved.get("states", {}).items() if key in self.by_id and isinstance(value, dict)}
                for state in self.states.values():
                    if state.get("status") == "checking":
                        state["status"] = "error"
                        state["error"] = "Previous refresh was interrupted; last successful snapshot retained."
                    if state.get("status") not in {"pending", "unchanged", "changed", "error"}:
                        state["status"] = "error"
                        state["error"] = "Invalid cached status; refresh this source."
                    if type(state.get("changeCount", 0)) is not int or state.get("changeCount", 0) < 0:
                        state["changeCount"] = 0
            except (OSError, ValueError, TypeError):
                self.states = {}

    def save_state(self, *, reserve_until=None):
        limit = self.event_id if reserve_until is None else reserve_until
        checkpoint = {"schemaVersion": 1, "states": self.states, "lastEventId": self.event_id,
                      "reservedEventId": limit}
        atomic_write(self.cache / "state.json", json.dumps(checkpoint, ensure_ascii=False, allow_nan=False).encode())
        self.reserved_event_id = limit

    def save_snapshot(self, source_id, body, max_bytes=DEFAULT_RESPONSE_BYTES):
        if type(max_bytes) is not int or not 0 < max_bytes <= MAX_REVIEWED_RESPONSE_BYTES or len(body) > max_bytes:
            raise ValueError("Source response exceeds the byte limit")
        target = self.cache / "snapshots" / f"{source_id}.body"
        with self.lock:
            old_size = target.stat().st_size if target.is_file() else 0
            if self.cache_bytes - old_size + len(body) > MAX_CACHE_BYTES:
                raise ValueError("Local source snapshot cache reached its 256 MiB limit; previous evidence retained")
            if shutil.disk_usage(self.root).free < len(body) + DISK_RESERVE_BYTES:
                raise ValueError("Insufficient free disk space; previous source snapshot retained")
            atomic_write(target, body)
            self.cache_bytes += len(body) - old_size

    def prices(self):
        def read(path):
            if not path.is_file():
                return {"asOf": None, "models": []}
            if path.stat().st_size > 4 * 1024 * 1024:
                raise ValueError("Pricing ledger exceeds the byte limit")
            return json.loads(path.read_text())

        base = read(self.root / "data/pricing/models.json")
        cached = read(self.cache / "prices.json")
        identity = lambda model: model.get("modelId", model.get("id"))

        def verified(model):
            value = model.get("freshness", {}).get("lastSuccessAt") or model.get("verifiedAt")
            try:
                return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() if value else 0
            except (ValueError, TypeError):
                return 0

        if base.get("models"):
            existing = {identity(model): model for model in cached.get("models", [])}
            models = []
            for model in base["models"]:
                prior = existing.get(identity(model))
                compatible = prior and prior.get("sourceUrl") == model.get("sourceUrl") and prior.get("provider") == model.get("provider")
                models.append(prior if compatible and verified(prior) >= verified(model) else model)
            ledger = {**base, "models": models}
            dates = [value for value in [base.get("asOf"), cached.get("asOf")] if isinstance(value, str)]
            ledger["asOf"] = max(dates) if dates else None
        else:
            ledger = cached if cached.get("models") else base
        required_conditions = {}
        for dependencies in self.pricing_dependencies.values():
            for dependency in dependencies:
                for model_id in dependency["modelIds"]:
                    required_conditions.setdefault(model_id, set()).add(dependency["url"])
        for model in ledger["models"]:
            required = required_conditions.get(model.get("modelId"))
            if not required or model.get("priceStatus") != "verified":
                continue
            version = model.get("adapterVersion", 0)
            documented = {entry.get("url") for entry in model.get("conditionsSources", [])
                          if model.get("modelId") in entry.get("modelIds", [])}
            if type(version) is not int or version < 2 or not required.issubset(documented):
                freshness = model.get("freshness", {})
                model["stale"] = True
                model["freshness"] = {**failed_check(freshness), "status": "stale", "error": "Current billing conditions have not been checked by this adapter version. Fetch this source to verify them.",
                                      "lastSuccessAt": freshness.get("lastSuccessAt") or model.get("verifiedAt")}
        for source in self.sources:
            state = self.states.get(source["id"], {})
            if source["kind"] != "pricing" or state.get("pricingStatus") != "stale":
                continue
            affected = set(source.get("modelIds", []))
            for model in ledger["models"]:
                if model.get("modelId", model.get("id")) in affected:
                    freshness = model.get("freshness", {})
                    model["stale"] = True
                    model["freshness"] = {**failed_check(freshness), "status": "stale", "checkedAt": state.get("lastCheckedAt"), "error": state.get("pricingError") or state.get("error"), "lastSuccessAt": freshness.get("lastSuccessAt") or model.get("verifiedAt")}
        checked_at = now()
        current_time = datetime.fromisoformat(checked_at).timestamp()
        for model in ledger["models"]:
            if model.get("priceStatus") != "verified":
                continue
            freshness = model.get("freshness", {})
            if model.get("stale") or freshness.get("status") == "stale":
                continue
            last_success = freshness.get("lastSuccessAt") or model.get("verifiedAt")
            try:
                timestamp = datetime.fromisoformat(last_success.replace("Z", "+00:00"))
                if timestamp.tzinfo is None:
                    raise ValueError("Verification timestamp needs a timezone")
                age = current_time - timestamp.timestamp()
                if age < -300:
                    raise ValueError("Verification timestamp is in the future")
                expired = age > PRICE_MAX_AGE_SECONDS
                message = "Last successful pricing verification is older than 24 hours. Fetch official pricing to verify current rates."
            except (AttributeError, TypeError, ValueError, OverflowError):
                expired = True
                message = "Pricing has no valid verification time. Fetch official pricing to verify current rates."
            if expired:
                model["stale"] = True
                model["freshness"] = {**freshness, "status": "stale", "error": message,
                                      "lastSuccessAt": last_success, "reason": "verification-age"}
        ledger["pricingFreshnessPolicy"] = {"maxAgeSeconds": PRICE_MAX_AGE_SECONDS, "evaluatedAt": checked_at}
        return ledger

    def fetch_price_conditions(self, source_id):
        documents = {}
        for dependency in self.pricing_dependencies.get(source_id, []):
            try:
                result = self.fetch(dependency["url"], self.allowed_hosts)
                self.save_snapshot(dependency["id"], result["body"])
                documents[dependency["url"]] = {**result, "checkedAt": now()}
            except Exception as error:
                raise ValueError(f"Required billing-condition source {dependency['id']} failed: {error}") from error
        return documents

    def update_prices(self, source, result=None, error=None, condition_documents=None):
        original = source.get("pricingSource")
        if original is None:
            return None
        with self.lock:
            previous = self.prices()
            try:
                if error:
                    raise ValueError(error)
                from .pricing import parse_prices
                updated = parse_prices(original, result["body"], result["contentType"], previous,
                                       condition_documents=condition_documents)
                atomic_write(self.cache / "prices.json", json.dumps(updated, ensure_ascii=False, allow_nan=False).encode())
                self.emit("pricing-updated", source["id"], "Official pricing parsed successfully; exact model identities and source conditions retained")
                return None
            except (ImportError, ValueError, KeyError, TypeError) as parse_error:
                message = str(parse_error)[:300]
                affected = set(original.get("modelIds", []))
                for model in previous.get("models", []):
                    if model.get("modelId", model.get("id")) in affected:
                        freshness = model.get("freshness", {})
                        model["freshness"] = {**failed_check(freshness), "status": "stale", "checkedAt": now(), "error": message, "lastSuccessAt": freshness.get("lastSuccessAt") or model.get("verifiedAt")}
                        model["stale"] = True
                atomic_write(self.cache / "prices.json", json.dumps(previous, ensure_ascii=False, allow_nan=False).encode())
                self.emit("pricing-stale", source["id"], "Official pricing could not be parsed or retrieved; previous values remain explicitly stale")
                return message

    def emit(self, event_type, source_id=None, message=""):
        if self.event_id >= self.reserved_event_id:
            try:
                self.save_state(reserve_until=self.event_id + EVENT_CURSOR_BLOCK)
            except OSError as error:
                # Polling and source checks can continue. Resume event
                # delivery once the store can allocate a unique cursor.
                self.event_stream_error = f"Could not persist event cursor: {error}"
                return
            self.event_stream_error = None
        self.event_id += 1
        event = {"id": self.event_id, "type": event_type, "sourceId": source_id, "at": now(), "message": message}
        self.events.append(event)
        self.events = self.events[-250:]
        self.condition.notify_all()

    def public_source(self, source):
        state = {"status": "pending", "checkedAt": None, "lastCheckedAt": None, "lastSuccessAt": None, "sha256": None, "contentChanged": None, "changeCount": 0, "error": None, **self.states.get(source["id"], {})}
        return {**source, "conditionSources": self.pricing_dependencies.get(source["id"], []), "state": state, **state}

    def status_partition(self):
        """Every registered source in exactly one current state. The caller holds the lock, so a
        refresh in flight is counted as it is: its sources are `checking`, never double-counted.
        `changed` is the last check's result, not the ever-changed counter (`counts.changed`)."""
        partition = dict.fromkeys(SOURCE_STATES, 0)
        for source in self.sources:
            status = self.states.get(source["id"], {}).get("status", "pending")
            # A state this version does not know is reported as a failure, as load_state does.
            partition[status if status in partition else "error"] += 1
        return partition

    def status(self):
        with self.lock:
            states = [self.states.get(source["id"], {}) for source in self.sources]
            by_status = self.status_partition()
            counts = {
                "total": len(states),
                "checked": sum(bool(state.get("lastCheckedAt")) for state in states),
                "changed": sum(state.get("changeCount", 0) > 0 for state in states),
                "errors": by_status["error"],
                "byStatus": by_status,
            }
            return {"service": "unibench-local-sources/1", "running": self.refresh["running"], "registryVersion": self.registry_version, "summary": counts, "counts": counts, "refresh": dict(self.refresh), "monitor": dict(self.monitor), "lastEventId": self.event_id, "eventStreamError": self.event_stream_error, "events": self.events[-30:], "coverage": {"benchmarkRecords": len(self.coverage), "withFixedSource": len(self.coverage), "modelRecords": len(self.model_coverage), "withModelSource": sum(bool(model["releaseSourceUrl"] or model["reports"] or model["pricingSourceUrl"]) for model in self.model_coverage)}}

    def listing(self, kind="", query="", limit=100, offset=0):
        kind = {"price": "pricing", "prices": "pricing", "benchmarks": "benchmark", "reports": "report", "releases": "release"}.get(kind, kind)
        # Availability sources are listed only when asked for, so registry totals stay the registry's.
        pool = self.availability_sources if kind == "availability" else self.sources
        with self.lock:
            items = [source for source in pool if (not kind or source["kind"] == kind) and (not query or query.lower() in (source["name"] + " " + source["url"] + " " + " ".join(source["relatedIds"])).lower())]
            return {"sources": [self.public_source(source) for source in items[offset:offset + limit]], "total": len(items), "offset": offset, "limit": limit, "registryVersion": self.registry_version}

    def select(self, data):
        ids = data.get("sourceIds")
        if ids is not None and (not isinstance(ids, list) or any(not isinstance(value, str) for value in ids)):
            raise ValueError("sourceIds must be a list of fixed registry IDs")
        if ids:
            if len(ids) > 5000 or any(value not in self.by_id for value in ids):
                raise ValueError("Unknown source ID or too many source IDs")
            return list(dict.fromkeys(ids))
        scope = data.get("scope", "all")
        kinds = {"all": None, "price": "pricing", "prices": "pricing", "pricing": "pricing", "report": "report", "reports": "report", "benchmark": "benchmark", "benchmarks": "benchmark", "release": "release", "releases": "release", "review": "review", "research": "research"}
        if scope == "availability":
            return [source["id"] for source in self.availability_sources if source["enabled"]]
        if scope not in kinds:
            raise ValueError("Unknown source scope")
        return [source["id"] for source in self.sources if kinds[scope] is None or source["kind"] == kinds[scope]]

    def start_refresh(self, ids):
        with self.lock:
            if self.refresh["running"]:
                return {"accepted": False, "reason": "A refresh is already running", **self.refresh}
            if not ids:
                raise ValueError("No registered sources in the selected scope")
            job_id = hashlib.sha256(f"{time.time_ns()}:{ids}".encode()).hexdigest()[:16]
            self.refresh = {"running": True, "queued": len(ids), "completed": 0, "total": len(ids), "jobId": job_id, "startedAt": now()}
            self.emit("refresh-started", message=f"Checking {len(ids)} fixed sources")
            threading.Thread(target=self.run_refresh, args=(ids,), daemon=True).start()
            return {"accepted": True, **self.refresh}

    def availability(self):
        """The committed availability baseline with this machine's own checks laid over it.

        Local checks never change a status (the two-observation rule belongs to the scheduled
        job); they add what this machine saw, per row, and refresh source health. Rows whose
        sources have failed for 48 hours are marked stale.
        """
        from . import availability as av

        def read(path, default):
            if not path.is_file():
                return default
            if path.stat().st_size > 8 * 1024 * 1024:
                raise ValueError("Availability file exceeds the byte limit")
            return json.loads(path.read_text())

        status = read(self.root / "data/availability/status.json", None)
        checks = read(self.root / "data/availability/checks.json", {"sources": {}})
        if status is None:
            return {"schemaVersion": 1, "builtAt": None, "rows": [], "checks": checks, "local": None}
        local = read(self.cache / "availability.json", {"sources": {}})
        sources = dict(checks.get("sources", {}))
        seen = {}
        for source_id, entry in local.get("sources", {}).items():
            base = sources.get(source_id, {})
            if (entry.get("lastCheckedAt") or "") > (base.get("lastCheckedAt") or ""):
                sources[source_id] = {**base, **{k: entry.get(k) for k in ("lastCheckedAt", "lastSuccessAt", "status", "error", "sha256", "failingSince")
                                                 if k in entry},
                                      "checkedLocally": True}
            for observation in entry.get("observations", []):
                seen.setdefault((observation["platform"], av.fold(observation["apiId"])), {
                    "status": observation["status"], "sourceId": source_id, "checkedAt": entry.get("lastCheckedAt"),
                    "snippet": observation.get("snippet")})
        merged = {**checks, "sources": sources}
        moment = datetime.now(timezone.utc)
        rows = []
        for row in av.expand_status(status):
            stale = av.stale_sources(merged, row["provider"], row["platform"], moment)
            local_seen = next((seen[(row["platform"], av.fold(api_id))] for api_id in row["apiIds"] if (row["platform"], av.fold(api_id)) in seen), None)
            rows.append({**row, "stale": bool(stale), "staleSources": stale, "localObservation": local_seen})
        return {"schemaVersion": status.get("schemaVersion", 1), "builtAt": status.get("builtAt"), "seededAt": status.get("seededAt"),
                "rows": rows, "checks": merged, "evaluatedAt": moment.isoformat()}

    def refresh_availability(self, source_id):
        """Fetch one API-docs source and record what its adapter saw, in the local cache only."""
        from . import availability as av
        source = self.by_id[source_id]
        settings = source["availabilitySource"]
        identities_path = self.root / "data/availability/identities.json"
        identities = json.loads(identities_path.read_text()).get("identities", []) if identities_path.is_file() else []
        mapped = [a["id"] for identity in identities if settings["id"] in identity.get("sourceIds", []) for a in identity["apiIds"]]
        path = self.cache / "availability.json"

        def record(entry):
            with self.lock:
                cached = json.loads(path.read_text()) if path.is_file() and path.stat().st_size <= 8 * 1024 * 1024 else {"sources": {}}
                previous = cached.setdefault("sources", {}).get(settings["id"], {})
                if entry["status"] == "error":
                    # A failed local check keeps what this machine last saw, and says it failed:
                    # /api/availability then shows the source as failing, never as fresh.
                    # Its observations are dropped: they were seen at an earlier time this entry no longer names.
                    kept = {k: v for k, v in previous.items() if k != "observations"}
                    entry = {**kept, **entry, "failingSince": previous.get("failingSince") or entry["lastCheckedAt"]}
                cached["sources"][settings["id"]] = entry
                atomic_write(path, json.dumps(cached, ensure_ascii=False, allow_nan=False).encode())

        try:
            result = self.fetch(source["url"], set(source["allowHosts"]))
        except Exception as error:
            record({"lastCheckedAt": now(), "status": "error", "error": f"fetch: {error}"[:300]})
            raise
        checked = now()
        entry = {"lastCheckedAt": checked, "sha256": hashlib.sha256(result["body"]).hexdigest(), "observations": []}
        try:
            entry["observations"] = av.run_adapter(settings["adapter"], [{"body": result["body"], "url": source["url"]}], {
                "sourceId": settings["id"], "platform": settings["platform"], "provider": settings["provider"],
                "today": checked[:10], "layout": settings.get("layout"), "mappedApiIds": mapped})
            entry.update({"status": "ok", "lastSuccessAt": checked, "error": None, "failingSince": None})
        except av.LayoutError as error:
            entry.update({"status": "error", "error": f"layout: {error}"[:300]})
            del entry["observations"]
        record(entry)
        if entry["status"] == "error":
            raise ValueError(entry["error"])
        return result

    def refresh_one(self, source_id):
        with self.lock:
            previous = dict(self.states.get(source_id, {}))
            self.states[source_id] = {**previous, "status": "checking", "error": None}
        if self.by_id[source_id]["kind"] == "availability":
            return self.refresh_one_availability(source_id, previous)
        try:
            source = self.by_id[source_id]
            maximum = source.get("maxBytes", DEFAULT_RESPONSE_BYTES)
            result = self.fetch(source["url"], self.allowed_hosts, max_bytes=maximum) if "maxBytes" in source else self.fetch(source["url"], self.allowed_hosts)
            digest = hashlib.sha256(result["body"]).hexdigest()
            first = not previous.get("sha256")
            changed = not first and digest != previous["sha256"]
            self.save_snapshot(source_id, result["body"], max_bytes=maximum)
            try:
                try:
                    documents = self.fetch_price_conditions(source_id)
                except ValueError as error:
                    pricing_error = self.update_prices(self.by_id[source_id], error=str(error))
                else:
                    pricing_error = self.update_prices(self.by_id[source_id], result=result, condition_documents=documents)
            except (OSError, ValueError) as error:
                pricing_error = f"Pricing cache update failed: {error}"
                with self.lock:
                    self.emit("pricing-stale", source_id, pricing_error[:300])
            checked = now()
            state = {**previous, "status": "changed" if changed else "unchanged", "checkedAt": checked, "lastCheckedAt": checked, "lastSuccessAt": checked, "sha256": digest, "bytes": len(result["body"]), "contentType": result["contentType"], "finalUrl": result["finalUrl"], "httpStatus": result["httpStatus"], "firstCheck": first, "contentChanged": changed, "changeCount": previous.get("changeCount", 0) + int(changed), "error": None}
            if changed:
                state["lastChangedAt"] = checked
            if self.by_id[source_id]["kind"] == "pricing":
                state["pricingStatus"] = "stale" if pricing_error else "fresh"
                state["pricingError"] = pricing_error
            with self.lock:
                self.states[source_id] = state
                self.emit("baseline" if first else "changed" if changed else "unchanged", source_id, "First successful source baseline recorded" if first else "Source bytes changed; review is required before changing benchmark/pricing data" if changed else "Source bytes unchanged")
        except Exception as error:
            checked = now()
            try:
                self.update_prices(self.by_id[source_id], error=str(error))
            except (OSError, ValueError):
                pass
            with self.lock:
                self.states[source_id] = {**previous, "status": "error", "checkedAt": checked, "lastCheckedAt": checked, "contentChanged": None, "error": str(error)[:300]}
                if self.by_id[source_id]["kind"] == "pricing":
                    self.states[source_id].update({"pricingStatus": "stale", "pricingError": str(error)[:300]})
                self.emit("error", source_id, str(error)[:300])

    def refresh_one_availability(self, source_id, previous):
        try:
            result = self.refresh_availability(source_id)
            digest = hashlib.sha256(result["body"]).hexdigest()
            checked = now()
            changed = bool(previous.get("sha256")) and digest != previous["sha256"]
            with self.lock:
                self.states[source_id] = {**previous, "status": "changed" if changed else "unchanged", "checkedAt": checked,
                                          "lastCheckedAt": checked, "lastSuccessAt": checked, "sha256": digest, "bytes": len(result["body"]),
                                          "contentType": result.get("contentType"), "finalUrl": result.get("finalUrl"), "httpStatus": result.get("httpStatus"),
                                          "firstCheck": not previous.get("sha256"), "contentChanged": changed,
                                          "changeCount": previous.get("changeCount", 0) + int(changed), "error": None}
                self.emit("availability-checked", source_id, "API docs read locally; the committed status changes only after two scheduled checks agree")
        except Exception as error:
            checked = now()
            with self.lock:
                self.states[source_id] = {**previous, "status": "error", "checkedAt": checked, "lastCheckedAt": checked, "contentChanged": None, "error": str(error)[:300]}
                self.emit("error", source_id, str(error)[:300])

    def run_refresh(self, ids):
        try:
            with ThreadPoolExecutor(max_workers=self.workers, thread_name_prefix="source-fetch") as pool:
                futures = [pool.submit(self.refresh_one, source_id) for source_id in ids]
                for future in as_completed(futures):
                    future.result()
                    with self.lock:
                        self.refresh["completed"] += 1
                        self.refresh["queued"] = self.refresh["total"] - self.refresh["completed"]
                        if self.refresh["completed"] % 10 == 0:
                            try:
                                self.save_state(reserve_until=self.reserved_event_id)
                            except OSError as error:
                                self.emit("error", message=f"Could not persist source cache: {error}")
        finally:
            with self.lock:
                self.refresh["running"] = False
                self.refresh["finishedAt"] = now()
                self.emit("refresh-completed", message=f"Checked {self.refresh['completed']} sources")
                # Waiters acquire this same lock before reading the event.
                # Persist its cursor together with the completed source states.
                try:
                    self.save_state()
                except OSError as error:
                    self.emit("error", message=f"Could not persist source cache: {error}")

    def set_monitor(self, data):
        enabled = data.get("enabled")
        if not isinstance(enabled, bool):
            raise ValueError("enabled must be a boolean")
        interval = data.get("intervalSeconds", 900)
        if isinstance(interval, bool) or not isinstance(interval, (int, float)) or not 60 <= interval <= 86400:
            raise ValueError("intervalSeconds must be between 60 and 86400")
        ids = self.select(data)
        if len(ids) > 100 and interval < 900:
            raise ValueError("Monitoring over 100 sources requires an interval of at least 900 seconds")
        with self.lock:
            self.monitor = {"enabled": enabled, "intervalSeconds": int(interval), "sourceIds": ids, "nextRunAt": datetime.fromtimestamp(time.time() + interval, timezone.utc).isoformat() if enabled else None}
            self.emit("monitor", message="Source monitoring enabled" if enabled else "Source monitoring stopped")
            return dict(self.monitor)

    def schedule(self):
        while not self.stop_event.wait(1):
            with self.lock:
                if not self.monitor["enabled"] or self.refresh["running"]:
                    continue
                if datetime.fromisoformat(self.monitor["nextRunAt"]).timestamp() > time.time():
                    continue
                ids = list(self.monitor["sourceIds"])
                interval = self.monitor["intervalSeconds"]
                self.monitor["nextRunAt"] = datetime.fromtimestamp(time.time() + interval, timezone.utc).isoformat()
            self.start_refresh(ids)

    def close(self):
        self.stop_event.set()
        self.scheduler.join(timeout=2)


def make_handler(service):
    class Handler(BaseHTTPRequestHandler):
        server_version = "UniBenchLocal/1"

        def log_message(self, format, *args):
            if args and str(args[1] if len(args) > 1 else "").startswith("5"):
                super().log_message(format, *args)

        def boundary(self, mutation=False):
            host = self.headers.get("Host", "")
            # The dev UI on 4317 proxies here with its own Host. A clean-copy check runs its own
            # UI on another port (SPEC §8 step 3) and names it in ATLAS_UI_PORT; still loopback only.
            ui_port = os.environ.get("ATLAS_UI_PORT", "4317")
            ui_port = ui_port if ui_port.isdigit() else "4317"
            allowed = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}", "127.0.0.1:4317", "localhost:4317",
                       f"127.0.0.1:{ui_port}", f"localhost:{ui_port}"}
            if host not in allowed:
                self.json_response(403, {"error": "Loopback Host header required"})
                return False
            origin = self.headers.get("Origin")
            allowed_origins = {"http://" + item for item in allowed}
            if origin and origin not in allowed_origins:
                self.json_response(403, {"error": "Cross-origin requests are not allowed"})
                return False
            if mutation and self.headers.get("Sec-Fetch-Site") == "cross-site":
                self.json_response(403, {"error": "Cross-site mutation is not allowed"})
                return False
            return True

        def json_response(self, status, value):
            encoded = json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(encoded)

        def do_GET(self):
            if not self.boundary():
                return
            parsed = urlsplit(self.path)
            path = parsed.path
            params = parse_qs(parsed.query)
            if path == "/api/status":
                return self.json_response(200, service.status())
            if path == "/api/sources":
                try:
                    limit = min(5000, max(1, int(params.get("limit", ["100"])[0])))
                    offset = max(0, int(params.get("offset", ["0"])[0]))
                    return self.json_response(200, service.listing(params.get("kind", [""])[0], params.get("query", [""])[0][:300], limit, offset))
                except ValueError:
                    return self.json_response(400, {"error": "Invalid pagination"})
            if path == "/api/coverage":
                return self.json_response(200, {"schemaVersion": 1, "benchmarks": service.coverage, "models": service.model_coverage, "registryVersion": service.registry_version})
            if path == "/api/prices":
                try:
                    return self.json_response(200, service.prices())
                except (OSError, ValueError):
                    return self.json_response(503, {"error": "Pricing ledger unavailable", "models": []})
            if path == "/api/availability":
                try:
                    return self.json_response(200, service.availability())
                except (OSError, ValueError, KeyError):
                    return self.json_response(503, {"error": "Availability data unavailable", "rows": []})
            if path == "/api/advisory/contracts":
                from .advisory import advisory_contract
                return self.json_response(200, advisory_contract())
            if path == "/api/events":
                return self.events(params)
            if path.startswith("/api/"):
                return self.json_response(404, {"error": "Unknown API endpoint"})
            return self.static(path)

        def events(self, params):
            try:
                after = int(params.get("after", [self.headers.get("Last-Event-ID", "0")])[0])
            except ValueError:
                return self.json_response(400, {"error": "Invalid event cursor"})
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                deadline = time.monotonic() + 25
                while time.monotonic() < deadline and not service.stop_event.is_set():
                    with service.condition:
                        entries = [event for event in service.events if event["id"] > after]
                        if not entries:
                            service.condition.wait(timeout=5)
                    for event in entries:
                        self.wfile.write(f"id: {event['id']}\nevent: source\ndata: {json.dumps(event)}\n\n".encode())
                        after = event["id"]
                    self.wfile.write(b": heartbeat\n\n")
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass

        def static(self, path):
            root = (service.root / "dist").resolve()
            decoded = unquote(path)
            if any(part.startswith(".") for part in Path(decoded).parts if part not in ("/", ".")):
                return self.json_response(404, {"error": "File not found"})
            target = (root / decoded.lstrip("/")).resolve()
            if not target.is_relative_to(root):
                return self.json_response(404, {"error": "File not found"})
            if not target.is_file():
                if Path(decoded).suffix:
                    return self.json_response(404, {"error": "File not found"})
                target = root / "index.html"
            if not target.is_file():
                return self.json_response(503, {"error": "Production build missing. Run npm run build, or use npm run dev."})
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(target.name)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(target.stat().st_size))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-cache" if target.name == "index.html" else "public, max-age=3600")
            self.end_headers()
            with target.open("rb") as stream:
                while chunk := stream.read(65536):
                    self.wfile.write(chunk)

        def do_POST(self):
            if not self.boundary(mutation=True):
                return
            if self.headers.get_content_type() != "application/json":
                return self.json_response(415, {"error": "Use application/json"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 131072:
                    return self.json_response(413, {"error": "Request body size is invalid"})
                self.connection.settimeout(10)
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict):
                    raise ValueError("JSON object required")
                path = urlsplit(self.path).path
                if path == "/api/advisory/review":
                    from .advisory import load_evidence_catalog, semantic_review
                    return self.json_response(200, semantic_review(data, evidence_catalog=load_evidence_catalog(service.root)))
                if path == "/api/advisory/propose":
                    from .advisory import load_evidence_catalog, propose
                    evidence_catalog = load_evidence_catalog(service.root)
                    return self.json_response(200, propose(data, evidence_catalog=evidence_catalog))
                if set(data) - {"sourceIds", "scope", "enabled", "intervalSeconds"}:
                    raise ValueError("Only fixed source IDs and monitor settings are accepted")
                if path == "/api/refresh":
                    result = service.start_refresh(service.select(data))
                    return self.json_response(202 if result["accepted"] else 409, result)
                if path == "/api/monitor":
                    return self.json_response(200, service.set_monitor(data))
                return self.json_response(404, {"error": "Unknown API endpoint"})
            except AdvisoryEvidenceUnavailable:
                return self.json_response(503, {"error": "Advisory evidence catalog unavailable"})
            except (ValueError, TypeError, TimeoutError) as error:
                return self.json_response(400, {"error": str(error)[:300]})

    return Handler


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4317)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--write-registry", action="store_true")
    args = parser.parse_args(argv)
    service = SourceService(workers=args.workers)
    if args.write_registry:
        target = ROOT / "data/live/source-registry.json"
        atomic_write(target, (json.dumps({"schemaVersion": 1, "registryVersion": service.registry_version, "benchmarkCount": len(service.coverage), "sources": service.sources, "benchmarks": service.coverage, "models": service.model_coverage}, ensure_ascii=False, indent=2) + "\n").encode())
        service.close()
        print(json.dumps({"output": str(target), "sources": len(service.sources), "benchmarks": len(service.coverage)}))
        return
    server = LocalHTTPServer(("127.0.0.1", args.port), make_handler(service))
    print(json.dumps({"service": "unibench-local-sources/1", "url": f"http://127.0.0.1:{args.port}", "sources": len(service.sources), "monitorEnabled": False}), flush=True)
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        service.close()
        server.server_close()


if __name__ == "__main__":
    main()
