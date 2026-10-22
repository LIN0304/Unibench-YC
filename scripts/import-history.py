#!/usr/bin/env python3
"""Import the sourced release, lifecycle and benchmark-version history.

Reads the research batches in ``.cache/redesign/history`` (or ``--from``) and
writes normalised copies to ``data/history``:

    releases.json            one row per sourced release record
    lifecycle.json           one row per API deprecation/retirement record
    benchmark-families.json  benchmark families and their versions
    manifest.json            inputs, counts, dropped rows, unknown enum values
    coverage.json            per provider: the window the batches surveyed

Every date keeps the word a reader needs to judge it (SPEC D-21):

    confirmed   a source URL plus an independent second check agreed
    unverified  no independent second check (or only one source)
    rejected    sources disagree, or the date was flagged; never drawn
    undated     no date, or no precision

The batches change shape between research passes, so the importer is tolerant
of new enum values: they are mapped to ``other``/``none``, kept verbatim in
``extra.raw`` and listed in ``manifest.unknownValues`` for a human to map. A
field with the wrong *type* is a different matter: it fails the import with a
``file:index:field`` report, because the record can no longer be read safely.

Stdlib only. ``--check`` re-imports in memory and diffs against the committed
files; it is skipped (exit 0) when the source directory is absent, as in CI.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
from datetime import date as calendar_date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pipeline_io import write_atomic  # noqa: E402
from providers import canonical_provider  # noqa: E402

DEFAULT_FROM = ROOT / ".cache/redesign/history"
DEFAULT_OUT = ROOT / "data/history"
SURVEY_FROM = "2023-01-01"  # the sourcing brief's window (SPEC D-22)
EVIDENCE_LIMIT = 300

RELEASE_KINDS = {"announcement", "ga", "api-availability", "preview", "open-weights", "paper"}
BENCH_DATE_KINDS = ("release", "announcement", "paper", "leaderboard-launch", "other")
PRECISIONS = {"day", "month", "quarter", "year"}

# verification.status -> how the importer reads it. "single-source" is a
# date with one source and no independent check, so it is never confirmed.
VERIFICATION_STATUSES = {
    "confirmed",
    "corrected",
    "unverified",
    "single-source",
    "no-date-claimed",
    "disputed",
    "refuted",
    "conflict",
    "invented",
}
REJECTING_STATUSES = {"disputed", "refuted", "conflict", "invented"}

# SPEC §7.1 retirementDateKind table.
RETIREMENT_KIND = {
    "exact": "exact",
    "retired-on": "exact",
    "announced-as-already-retired": "exact",
    "service-shutdown": "exact",
    "end-of-life": "exact",
    "scheduled-at-release": "exact",
    "not-before": "not-before",
    "at-earliest": "not-before",
    "earliest-possible": "not-before",
    "tba": "tba",
    "none-announced": "tba",
    "alias-repointed": "none",
    "redirect": "none",
    "scheduled-then-withdrawn": "none",
    "conflicting": "none",
    "tracker-reported": "none",
    "third-party-platform": "third-party-platform",
}

RELEASE_KEYS = {
    "provider", "model", "family", "apiIds", "kind", "date", "precision",
    "sourceUrl", "sourceTitle", "evidence", "sourceType", "inUniBench",
    "verified", "notes", "verification", "surface", "platform", "useAsRelease",
    "uniBenchIds", "dateMeaning",
}
LIFECYCLE_KEYS = {
    "provider", "apiId", "model", "modelMaker", "providerState",
    "deprecationDate", "retirementDate", "retirementDateKind", "replacement",
    "sourceUrl", "sourceTitle", "evidence", "sourceType", "surface", "platform",
    "platformScope", "routesTo", "conflict", "notSoonerThan", "inUniBench",
    "uniBenchIds", "verified", "verification", "notes",
}
BENCH_FAMILY_KEYS = {
    "family", "familyId", "name", "domain", "domainLabel", "maintainer",
    "homepage", "versions", "related", "implementations", "catalogIds", "notes",
}
BENCH_VERSION_KEYS = {
    "version", "label", "catalogIds", "relation", "orderIndex", "orderBasis",
    "existenceBasis", "releaseDate", "precision", "kind", "sourceUrl",
    "sourceTitle", "evidence", "sourceType", "verified", "unverifiedReason",
    "status", "exists", "verification", "notes", "implementation",
}
SUMMARY_KEYS = (
    "verification",
    "verificationRun",
    "verificationPass",
    "verificationPass2",
    "verificationPass3",
    "verificationPass4",
    "verificationSummary",
    "verificationCounts",
    "frontierMathCheck",
)


class ShapeError(ValueError):
    """A field with the wrong type: the record cannot be read safely."""


class Report:
    """Collects unknown enum values and dropped rows while importing."""

    def __init__(self) -> None:
        self.unknown: list[dict] = []
        self.dropped: list[dict] = []
        self.errors: list[str] = []

    def unknown_value(self, where: str, field: str, value) -> None:
        self.unknown.append({"at": where, "field": field, "value": value})


# --------------------------------------------------------------------- helpers


def expect(where: str, record: dict, field: str, types, required=False):
    """Read a field, failing loudly on a wrong type (never on a new value)."""
    if field not in record:
        if required:
            raise ShapeError(f"{where}:{field}: expected {_names(types)}, got missing")
        return None
    value = record[field]
    if not isinstance(value, types):
        raise ShapeError(
            f"{where}:{field}: expected {_names(types)}, got {type(value).__name__}"
        )
    return value


def _names(types) -> str:
    types = types if isinstance(types, tuple) else (types,)
    return " or ".join("null" if t is type(None) else t.__name__ for t in types)


def calendar(value) -> tuple[str | None, str | None]:
    """A real calendar date or month or year, with its precision."""
    if not isinstance(value, str):
        return None, None
    text = value.strip()[:10]
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            calendar_date.fromisoformat(text)
            return text, "day"
        if re.fullmatch(r"\d{4}-\d{2}", text):
            calendar_date.fromisoformat(text + "-01")
            return text, "month"
        if re.fullmatch(r"\d{4}", text):
            return text, "year"
    except ValueError:
        return None, None
    return None, None


GRAIN = {"year": 0, "quarter": 1, "month": 2, "day": 3}


def at_precision(value: str, stated) -> tuple[str, str]:
    """A date at its stated precision; never finer than the string allows.

    "2024-03-14" stated as month precision becomes "2024-03"; "2024-03"
    stated as day precision stays a month.
    """
    parsed = calendar(value)[1]
    if stated not in GRAIN or stated == "quarter" or GRAIN[stated] >= GRAIN[parsed]:
        return value, parsed
    return value[: {"year": 4, "month": 7}[stated]], stated


def trim(text, limit: int = EVIDENCE_LIMIT):
    """Verbatim evidence cut to the limit on a word boundary."""
    if not isinstance(text, str):
        return None
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    space = cut.rfind(" ")
    if space > limit // 2:
        cut = cut[:space]
    return cut.rstrip(" ,;:") + "…"


MONTHS = (
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)


def date_sentence(text, value: str | None):
    """The verbatim sentence of a long verifier note that states the date.

    Verifier notes often argue about several dates (an upper bound, a
    preview, the release); the shown evidence must be the sentence that
    carries the imported date, not the first 300 characters.
    """
    if not isinstance(text, str) or not value:
        return text
    year, month, day = (value.split("-") + [None, None])[:3]
    needles = [value]
    if month:
        name = MONTHS[int(month) - 1]
        if day:
            d = str(int(day))
            needles += [f"{d} {name[:3]} {year}", f"{d} {name} {year}", f"{name[:3]} {d}, {year}", f"{name} {d}, {year}"]
        needles += [f"{name} {year}", f"{name[:3]} {year}", f"{name[:3]}. {year}"]
    sentences = re.split(r"(?<=[.;])\s+(?=[A-Z\"'(])", " ".join(text.split()))
    for needle in needles:
        for sentence in sentences:
            if needle in sentence:
                return sentence
    return text


def slug(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).replace("’", "'").replace("–", "-")
    text = text.lower().replace("τ", "tau").replace("²", "2").replace("³", "3")
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")


def provider_key(where: str, field: str, name, report: Report) -> str:
    canonical = canonical_provider(name) if isinstance(name, str) else None
    if canonical:
        return canonical
    report.unknown_value(where, field, name)
    return name


def extra_of(record: dict, known: set[str]) -> dict:
    return {key: record[key] for key in sorted(record) if key not in known}


def verification_view(verification, date_basis: str | None = None) -> dict | None:
    """The parts of a verification object a reader needs, verbatim.

    A date the verifier found alone (the source claimed none) is a single
    source, whatever word the verifier used ("confirmed", "corrected"): no
    second agent checked the finder's own date. Its status reads
    "single-source" so no view can print "Confirmed" or "Corrected" for it;
    the verifier's own word stays in ``rawStatus``.
    """
    if not isinstance(verification, dict):
        return None
    note = verification.get("note") or verification.get("reason") or verification.get("notes")
    status = verification.get("status")
    found_alone = date_basis == "verifier-found" and status != "single-source"
    return {
        "status": "single-source" if found_alone else status,
        "url": verification.get("url"),
        "checkedOn": verification.get("checkedOn") or verification.get("verifiedOn"),
        "method": verification.get("method"),
        "note": trim(note if isinstance(note, str) else None, 400),
        **({"rawStatus": status} if found_alone else {}),
    }


def platform_of(surface, platform) -> str:
    """SPEC D-28: the platform a lifecycle or release row speaks for."""
    for value in (surface, platform):
        if not isinstance(value, str) or not value.strip():
            continue
        text = value.strip().lower()
        if text in {"api:tinker", "third-party:tinker"} or "tinker" in text:
            return "tinker"
        if text.startswith("third-party"):
            rest = text.split(":", 1)[1] if ":" in text else text
            return "third-party:" + slug(rest)
        if text in {"vertex-ai", "vertex"}:
            return "vertex"
    return "first-party-api"


def status_of(where: str, verification, report: Report) -> str | None:
    if verification is None:
        return None
    status = verification.get("status")
    if status in VERIFICATION_STATUSES:
        return status
    report.unknown_value(where, "verification.status", status)
    return "unverified"


def flagged_invented(verification) -> bool:
    if not isinstance(verification, dict):
        return False
    return verification.get("invented") is True or verification.get("inventedFlag") is True


def do_not_plot(record: dict, verification) -> str | None:
    """A verifier's explicit "do not plot" flag or a planned (future) date."""
    flag = verification.get("flag") if isinstance(verification, dict) else None
    if isinstance(flag, str) and "do not plot" in flag.lower():
        return "flagged by the verifier: " + trim(flag, 200)
    meaning = record.get("dateMeaning")
    if isinstance(meaning, str) and meaning.lower().startswith("planned"):
        return f"date meaning '{meaning}': a planned date, not an observed one"
    return None


# --------------------------------------------------------------------- releases


def import_release(batch: str, index: int, record: dict, verified_file: bool, report: Report):
    where = f"{batch}:{index}"
    provider = expect(where, record, "provider", str, required=True)
    model = expect(where, record, "model", str, required=True)
    api_ids = expect(where, record, "apiIds", (list, type(None))) or []
    if not all(isinstance(item, str) for item in api_ids):
        raise ShapeError(f"{where}:apiIds: expected list of str, got mixed list")
    kind = expect(where, record, "kind", (str, type(None)))
    raw_date = expect(where, record, "date", (str, type(None)))
    raw_precision = expect(where, record, "precision", (str, type(None)))
    source_url = expect(where, record, "sourceUrl", (str, type(None)))
    verification = expect(where, record, "verification", (dict, type(None)))
    for field in ("sourceTitle", "evidence", "sourceType", "notes", "family", "surface", "platform"):
        expect(where, record, field, (str, type(None)))
    for field in ("inUniBench", "verified", "useAsRelease"):
        expect(where, record, field, (bool, type(None)))
    uni_ids = expect(where, record, "uniBenchIds", (list, type(None))) or []

    extra = extra_of(record, RELEASE_KEYS)
    if kind not in RELEASE_KINDS:
        report.unknown_value(where, "kind", kind)
        extra["raw"] = {"kind": kind}
        kind = "other"
    if raw_precision is not None and raw_precision not in PRECISIONS:
        report.unknown_value(where, "precision", raw_precision)
        extra.setdefault("raw", {})["precision"] = raw_precision
        raw_precision = None

    date, _ = calendar(raw_date)
    if raw_date and not date:
        # A string that is not a real calendar date: reported, never guessed.
        report.unknown_value(where, "date", raw_date)
    precision = None
    if date and raw_precision:
        # A null precision leaves the record undated (D-21), even with a date.
        date, precision = at_precision(date, raw_precision)

    status = status_of(where, verification, report) if verified_file else None
    date_basis = "source" if date and precision else None
    check, reason = None, None
    if not verified_file:
        check, reason = "unverified", "no independent check file"
    elif verification is None:
        check, reason = "unverified", "no verification record"
    elif status in REJECTING_STATUSES or flagged_invented(verification):
        check, reason = "rejected", f"verification status {status}"
    elif verification.get("alternateDate") or verification.get("disputedDates"):
        check, reason = "rejected", "sources give another date"
    elif status == "corrected":
        found, found_precision = calendar(verification.get("date"))
        if found and date and precision:
            extra["original"] = {"date": date, "precision": precision}
            date, precision = at_precision(found, verification.get("precision"))
            check = "confirmed"
        elif found:
            # The source record had no date; the verifier found this one
            # alone, so it is a single-source date, never confirmed.
            date, precision, date_basis = found, found_precision, "verifier-found"
            check, reason = "unverified", "date found by the verifier alone; no independent check"
        else:
            check, reason = "unverified", "corrected without a corrected date"
    elif status == "confirmed":
        check = "confirmed"
    elif status == "single-source":
        if not (date and precision):
            found, found_precision = calendar(verification.get("date"))
            if found:
                date, precision, date_basis = found, found_precision, "verifier-found"
        check, reason = "unverified", "single source; no independent check"
    else:
        check, reason = "unverified", "not independently checked"

    if check == "confirmed" and not source_url:
        check, reason = "unverified", "confirmed without a source URL"
    if check == "confirmed":
        demote = do_not_plot(record, verification)
        if demote:
            check, reason = "unverified", demote
    if check == "confirmed" and date and date < SURVEY_FROM:
        check, reason = "unverified", "before survey window"
    if check != "rejected" and not (date and precision):
        check = "undated"
        reason = reason or "no date or no precision"
        date, precision = None, None

    surface = record.get("surface")
    return {
        "batch": batch,
        "ref": f"{batch}#{index}",
        "provider": provider_key(where, "provider", provider, report),
        "model": model,
        "family": record.get("family"),
        "apiIds": api_ids,
        "kind": kind,
        "date": date,
        "precision": precision,
        "check": check,
        "checkReason": reason,
        "dateBasis": date_basis if date else None,
        "sourceUrl": source_url,
        "sourceTitle": record.get("sourceTitle"),
        "sourceType": record.get("sourceType"),
        "evidence": trim(record.get("evidence")),
        "platform": platform_of(surface, record.get("platform")),
        "useAsRelease": record.get("useAsRelease") is not False
        and not (isinstance(surface, str) and surface.lower().startswith("third-party")),
        "inUniBench": record.get("inUniBench") is True,
        "uniBenchIds": [item for item in uni_ids if isinstance(item, str)],
        "verification": verification_view(verification, date_basis if date else None),
        "notes": record.get("notes"),
        "extra": extra,
    }


# -------------------------------------------------------------------- lifecycle


def import_lifecycle(batch: str, index: int, record: dict, verified_file: bool, report: Report):
    where = f"{batch}:lifecycle:{index}"
    provider = expect(where, record, "provider", str, required=True)
    if "apiId" not in record:
        raise ShapeError(f"{where}:apiId: expected str or null, got missing")
    # A null apiId is a declared "the doc did not show the id" (one Google
    # row); the row is kept for the record but can never become an identity.
    api_id = expect(where, record, "apiId", (str, type(None)))
    model = expect(where, record, "model", str, required=True)
    verification = expect(where, record, "verification", (dict, type(None)))
    for field in (
        "providerState", "deprecationDate", "retirementDate", "retirementDateKind",
        "replacement", "sourceUrl", "sourceTitle", "evidence", "sourceType",
        "surface", "platform", "platformScope", "routesTo", "notSoonerThan", "modelMaker", "notes",
    ):
        expect(where, record, field, (str, type(None)))
    expect(where, record, "conflict", (dict, str, bool, type(None)))
    expect(where, record, "verified", (bool, type(None)))

    surface = record.get("surface")
    if isinstance(surface, str) and surface.strip().lower() == "chatgpt":
        report.dropped.append(
            {"at": where, "apiId": api_id, "model": model, "reason": "surface chatgpt (D-28)"}
        )
        return None

    extra = extra_of(record, LIFECYCLE_KEYS)
    deprecation, _ = calendar(record.get("deprecationDate"))
    retirement, _ = calendar(record.get("retirementDate"))
    for field, parsed in (("deprecationDate", deprecation), ("retirementDate", retirement)):
        if record.get(field) and not parsed:
            report.unknown_value(where, field, record[field])
    provider_state = record.get("providerState")
    raw_kind = record.get("retirementDateKind")
    routes_to = record.get("routesTo")
    conflict = record.get("conflict") if isinstance(record.get("conflict"), dict) else None

    status = status_of(where, verification, report) if verified_file else None
    check, reason = None, None
    if not verified_file:
        check, reason = "unverified", "no independent check file"
    elif verification is None:
        check, reason = "unverified", "no verification record"
    elif status in REJECTING_STATUSES or flagged_invented(verification):
        check, reason = "rejected", f"verification status {status}"
    elif verification.get("disputedDates"):
        check, reason = "rejected", "sources give other dates"
    elif status == "corrected":
        named = {
            "deprecationDate": verification.get("correctedDeprecationDate"),
            "retirementDate": verification.get("correctedRetirementDate"),
        }
        if any(named.values()) or verification.get("correctedProviderState"):
            extra["original"] = {
                "deprecationDate": deprecation,
                "retirementDate": retirement,
                "providerState": provider_state,
            }
            if named["deprecationDate"]:
                deprecation = calendar(named["deprecationDate"])[0]
            if named["retirementDate"]:
                retirement = calendar(named["retirementDate"])[0]
                if raw_kind in (None, "tba", "none-announced"):
                    raw_kind = "exact"
            if verification.get("correctedProviderState"):
                provider_state = verification["correctedProviderState"]
            check = "confirmed"
        else:
            # The verifier's date does not say which field it corrects, so
            # nothing is applied and the row stays unverified.
            extra["correctedDate"] = verification.get("date")
            check, reason = "unverified", "corrected value not tied to a field"
    elif status == "confirmed":
        check = "confirmed"
    elif status == "single-source":
        check, reason = "unverified", "single source; no independent check"
    else:
        check, reason = "unverified", "not independently checked"
    if check == "confirmed" and not record.get("sourceUrl"):
        check, reason = "unverified", "confirmed without a source URL"

    if raw_kind is None:
        kind = "none"
    elif raw_kind in RETIREMENT_KIND:
        kind = RETIREMENT_KIND[raw_kind]
    else:
        report.unknown_value(where, "retirementDateKind", raw_kind)
        extra.setdefault("raw", {})["retirementDateKind"] = raw_kind
        kind = "none"
    if raw_kind == "tracker-reported" and record.get("sourceType") == "primary":
        kind = "exact"
    if raw_kind in ("alias-repointed", "redirect"):
        routes_to = routes_to or record.get("replacement")
    if raw_kind == "conflicting":
        conflict = conflict or {"reason": "sources give conflicting retirement dates"}
    if raw_kind == "scheduled-then-withdrawn":
        extra["withdrawn"] = "retirement was scheduled, then withdrawn"

    not_before = None
    if kind == "not-before":
        not_before = retirement or calendar(record.get("notSoonerThan"))[0]
        retirement = None
    elif kind not in ("exact", "third-party-platform") and retirement:
        # A retirement date is only a date when its kind is exact (§6.4
        # invariant 3); otherwise the printed value stays in extra.
        extra["rawRetirementDate"] = retirement
        retirement = None
    elif kind == "exact" and not retirement:
        kind = "none"

    return {
        "batch": batch,
        "ref": f"{batch}#lifecycle-{index}",
        "provider": provider_key(where, "provider", provider, report),
        "modelMaker": (canonical_provider(record["modelMaker"]) or record["modelMaker"])
        if isinstance(record.get("modelMaker"), str)
        else None,
        "apiId": api_id,
        "model": model,
        "providerState": provider_state,
        "deprecationDate": deprecation,
        "retirementDate": retirement,
        "retirementDateKind": kind,
        "retirementNotBefore": not_before,
        "replacement": record.get("replacement"),
        "routesTo": routes_to,
        "conflict": conflict,
        "platform": platform_of(surface, record.get("platform")),
        "platformScope": record.get("platformScope"),
        "check": check,
        "checkReason": reason,
        "sourceUrl": record.get("sourceUrl"),
        "sourceTitle": record.get("sourceTitle"),
        "sourceType": record.get("sourceType"),
        "evidence": trim(record.get("evidence")),
        "inUniBench": record.get("inUniBench") is True,
        "verification": verification_view(verification),
        "notes": record.get("notes"),
        "extra": extra,
    }


# ------------------------------------------------------------ benchmark history


def bench_date_kind(*hints) -> str:
    """Free-text date kinds from the verifiers, mapped by their words."""
    for hint in hints:
        if not isinstance(hint, str) or not hint.strip():
            continue
        text = hint.lower()
        if "leaderboard" in text:
            return "leaderboard-launch"
        if "paper" in text or "arxiv" in text:
            return "paper"
        if "announce" in text or "launch" in text or "introduc" in text:
            return "announcement"
        if text in ("release", "ga") or ("release" in text and "port" not in text):
            return "release"
        return "other"
    return "other"


def found_date(verification: dict):
    """The date a verifier found when the source record claimed none."""
    for key in ("date", "foundDate"):
        value, _ = calendar(verification.get(key))
        if value:
            value, precision = at_precision(value, verification.get("precision"))
            kind = verification.get("dateKind") or verification.get("kind")
            return value, precision, kind, verification.get("url"), None
    found = verification.get("foundReleaseDate")
    if isinstance(found, dict):
        value, _ = calendar(found.get("date"))
        if value:
            value, precision = at_precision(value, found.get("precision"))
            return value, precision, found.get("kind"), found.get("url") or verification.get("url"), (
                found.get("evidence") or found.get("basis")
            )
    return None


def import_bench_version(where: str, version: dict, verified_file: bool, report: Report):
    label = expect(where, version, "label", (str, type(None)))
    name = expect(where, version, "version", (str, type(None)))
    if label is None and name is None:
        raise ShapeError(f"{where}:version: expected str (version or label), got missing")
    catalog_ids = expect(where, version, "catalogIds", (list, type(None))) or []
    verification = expect(where, version, "verification", (dict, type(None)))
    raw_date = expect(where, version, "releaseDate", (str, type(None)))
    expect(where, version, "precision", (str, type(None)))
    expect(where, version, "kind", (str, type(None)))
    expect(where, version, "verified", (bool, type(None)))
    expect(where, version, "orderIndex", (int, float, type(None)))
    extra = extra_of(version, BENCH_VERSION_KEYS)

    status = status_of(where, verification, report) if verified_file else None
    date, precision = calendar(raw_date)
    if date:
        date, precision = at_precision(date, version.get("precision"))
    kind = bench_date_kind(version.get("kind"))
    source_url = version.get("sourceUrl")
    evidence = version.get("evidence")
    date_basis = "source" if date else None
    check, reason = None, None

    if not verified_file:
        check, reason = ("unverified", "no independent check file") if date else ("undated", "no date claimed")
    elif verification is None:
        check, reason = ("unverified", "no verification record") if date else ("undated", "no date claimed")
    elif status in REJECTING_STATUSES or flagged_invented(verification):
        check, reason = "rejected", f"verification status {status}"
    elif date:
        if status == "corrected":
            corrected, _ = calendar(verification.get("date"))
            if corrected:
                extra["original"] = {"date": date, "precision": precision}
                date, precision = at_precision(corrected, verification.get("precision"))
            check = "confirmed"
        elif status == "confirmed":
            check = "confirmed"
        else:
            check, reason = "unverified", (
                "single source; no independent check" if status == "single-source" else "not independently checked"
            )
    else:
        found = found_date(verification) if status != "no-date-claimed" else None
        if found:
            # The source claimed no date; whatever the verifier found it
            # found alone (one search or one paper page), so it is shown as
            # a dated but unverified, single-source date.
            date, precision, kind_hint, url, found_evidence = found
            kind = bench_date_kind(kind_hint, version.get("kind"))
            source_url = url or source_url
            # The found date's own basis when it has one; the verifier's
            # evidence can be about a different claim (an upper bound).
            evidence = found_evidence or date_sentence(verification.get("evidence"), date)
            date_basis = "verifier-found"
            check, reason = "unverified", "date found by the verifier alone; no independent check"
        else:
            check, reason = "undated", "no date found"

    if check == "confirmed" and not source_url:
        check, reason = "unverified", "confirmed without a source URL"
    if check in ("confirmed", "unverified") and not (date and precision):
        check, reason, date, precision = "undated", "no date or no precision", None, None

    exists = version.get("exists")
    if version.get("verified") is True and status in ("confirmed", "corrected"):
        existence = "confirmed"
    elif exists is True and status in ("confirmed", "corrected"):
        existence = "confirmed"
    elif (
        status == "confirmed"
        and isinstance(verification, dict)
        and "existence" in str(verification.get("scope") or "").lower()
    ):
        existence = "confirmed"
    elif catalog_ids:
        existence = "catalog"
    elif exists == "unknown":
        existence = "unknown"
    else:
        existence = "unverified"

    return {
        "label": name if name is not None else label,
        "fullLabel": label,
        "catalogIds": [item for item in catalog_ids if isinstance(item, str)],
        "relation": version.get("relation"),
        "implementation": version.get("implementation"),
        "orderIndex": version.get("orderIndex"),
        "orderBasis": version.get("orderBasis"),
        "existence": existence,
        "date": date if check != "undated" else None,
        "precision": precision if check != "undated" else None,
        "dateKind": kind,
        "dateBasis": date_basis if check != "undated" else None,
        "check": check,
        "checkReason": reason,
        "sourceUrl": source_url,
        "evidence": trim(evidence),
        "verification": verification_view(verification, date_basis if check != "undated" else None),
        "notes": trim(version.get("notes"), 400),
        "extra": {key: extra[key] for key in sorted(extra) if key in ("original", "kindInCatalog")},
    }


def import_bench_family(batch: str, index: int, family: dict, verified_file: bool, report: Report):
    where = f"{batch}:{index}"
    raw_family = expect(where, family, "family", str, required=True)
    family_id = expect(where, family, "familyId", (str, type(None)))
    name = expect(where, family, "name", (str, type(None)))
    versions = expect(where, family, "versions", list, required=True)
    expect(where, family, "domain", (str, type(None)))
    if not family_id:
        family_id = raw_family if re.fullmatch(r"[a-z0-9-]+", raw_family) else slug(raw_family)
    label = name or (raw_family if not re.fullmatch(r"[a-z0-9-]+", raw_family) else raw_family)
    imported = []
    for position, version in enumerate(versions):
        if not isinstance(version, dict):
            raise ShapeError(f"{where}:versions[{position}]: expected object, got {type(version).__name__}")
        imported.append(import_bench_version(f"{where}:versions[{position}]", version, verified_file, report))
    flags = {key: family[key] for key in ("seedOnly", "scoreOnly", "internalOnly", "reportOnly") if family.get(key)}
    return {
        "batch": batch,
        "ref": f"{batch}#{index}",
        "familyId": family_id,
        "label": label,
        "domain": family.get("domain"),
        "maintainer": family.get("maintainer"),
        "homepage": family.get("homepage"),
        "catalogIds": [item for item in family.get("catalogIds") or [] if isinstance(item, str)],
        "related": family.get("related") if isinstance(family.get("related"), list) else [],
        "implementations": family.get("implementations")
        if isinstance(family.get("implementations"), list)
        else [],
        "flags": flags,
        "notes": trim(family.get("notes"), 400),
        "versions": imported,
    }


# ------------------------------------------------------------------- the import


def batch_date(document: dict) -> str | None:
    for key in ("generatedAt", "generatedOn"):
        value, _ = calendar(document.get(key))
        if value:
            return value
    return None


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def select_batches(source: Path) -> list[tuple[str, Path, bool]]:
    stems: dict[str, tuple[Path, bool]] = {}
    for path in sorted(source.glob("*.json")):
        if path.name.endswith(".verified.json"):
            stems[path.name[: -len(".verified.json")]] = (path, True)
        else:
            stems.setdefault(path.stem, (path, False))
    return [(stem, path, verified) for stem, (path, verified) in sorted(stems.items())]


def collapse(rows: list[dict], identity) -> list[dict]:
    """Identical duplicates collapse; the first reference wins."""
    seen, kept = set(), []
    for row in rows:
        key = identity(row)
        if key in seen:
            continue
        seen.add(key)
        kept.append(row)
    return kept


def release_identity(row: dict) -> str:
    view = {key: row[key] for key in row if key not in ("batch", "ref")}
    return json.dumps(view, sort_keys=True, ensure_ascii=False)


def conflict_key(row: dict) -> tuple:
    ids = tuple(sorted(row["apiIds"]))
    return (row["provider"], row["kind"], ids or slug(row["model"]))


def reject_confirmed_conflicts(rows: list[dict]) -> None:
    """Two confirmed records for one key with different dates: both rejected.

    Previews are exempt: one model can have several (a private preview, then
    a public one, then an experimental build), so two confirmed preview dates
    are two events, not one claim the sources disagree on. Gemini 1.5 Pro's
    private (February 2024) and public (9 April 2024) previews are the case.
    """
    groups: dict[tuple, list[dict]] = {}
    for row in rows:
        if row["check"] == "confirmed" and row["kind"] != "preview":
            groups.setdefault(conflict_key(row), []).append(row)
    for group in groups.values():
        if len({row["date"] for row in group}) > 1:
            for row in group:
                row["check"] = "rejected"
                row["checkReason"] = "confirmed records disagree on the date"


def counts(rows: list[dict]) -> dict:
    out = {"confirmed": 0, "unverified": 0, "rejected": 0, "undated": 0}
    for row in rows:
        out[row["check"]] += 1
    return out


def apply_overrides(coverage: dict, overrides: dict) -> dict:
    for provider, override in sorted((overrides.get("providers") or overrides).items()):
        if provider not in coverage or not isinstance(override, dict):
            continue
        row = coverage[provider]
        start = calendar(override.get("surveyedFrom"))[0]
        end = calendar(override.get("surveyedThrough"))[0]
        # Overrides may only narrow the surveyed range, never widen it.
        if start and (row["surveyedFrom"] is None or start > row["surveyedFrom"]):
            row["surveyedFrom"] = start
        if end and (row["surveyedThrough"] is None or end < row["surveyedThrough"]):
            row["surveyedThrough"] = end
        if isinstance(override.get("gaps"), list):
            row["gaps"] = row["gaps"] + [gap for gap in override["gaps"] if isinstance(gap, str)]
        row["overridden"] = True
    return coverage


def build(source: Path, out: Path) -> dict[str, dict]:
    """Import every batch; returns {filename: document}. Raises ShapeError."""
    report = Report()
    releases, lifecycle, families = [], [], []
    inputs, summaries, coverage = [], {}, {}
    newest = None

    for stem, path, verified in select_batches(source):
        document = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(document, dict):
            raise ShapeError(f"{stem}: expected object at top level, got {type(document).__name__}")
        generated = batch_date(document)
        newest = max(filter(None, (newest, generated)), default=None)
        summary = {key: document[key] for key in SUMMARY_KEYS if key in document}
        if summary:
            summaries[stem] = summary
        records = 0
        if "releases" in document or "lifecycle" in document:
            batch_providers = set()
            for index, record in enumerate(expect(stem, document, "releases", (list, type(None))) or []):
                if not isinstance(record, dict):
                    raise ShapeError(f"{stem}:{index}: expected object, got {type(record).__name__}")
                row = import_release(stem, index, record, verified, report)
                releases.append(row)
                batch_providers.add(row["provider"])
                records += 1
            for index, record in enumerate(expect(stem, document, "lifecycle", (list, type(None))) or []):
                if not isinstance(record, dict):
                    raise ShapeError(f"{stem}:lifecycle:{index}: expected object, got {type(record).__name__}")
                row = import_lifecycle(stem, index, record, verified, report)
                records += 1
                if row is not None:
                    lifecycle.append(row)
                    batch_providers.add(row["provider"])
            for source_row in document.get("sources") or []:
                if isinstance(source_row, dict) and isinstance(source_row.get("provider"), str):
                    canonical = canonical_provider(source_row["provider"])
                    if canonical:
                        batch_providers.add(canonical)
            gaps = [gap for gap in document.get("gaps") or [] if isinstance(gap, str)]
            for provider in sorted(p for p in batch_providers if canonical_provider(p)):
                row = coverage.setdefault(
                    provider,
                    {"surveyedFrom": SURVEY_FROM, "surveyedThrough": None, "batch": None, "gaps": []},
                )
                if row["surveyedThrough"] is None or (generated and generated > row["surveyedThrough"]):
                    row["surveyedThrough"] = generated
                row["batch"] = stem if row["batch"] is None else "+".join(sorted({*row["batch"].split("+"), stem}))
                row["gaps"] = row["gaps"] + gaps
        elif "families" in document:
            for index, family in enumerate(document["families"]):
                if not isinstance(family, dict):
                    raise ShapeError(f"{stem}:{index}: expected object, got {type(family).__name__}")
                families.append(import_bench_family(stem, index, family, verified, report))
                records += 1
        else:
            report.unknown_value(stem, "batch", "no releases, lifecycle or families")
        inputs.append(
            {
                "file": path.relative_to(source).as_posix(),
                "sha256": sha256(path),
                "verifiedFile": verified,
                "generated": generated,
                "records": records,
            }
        )

    releases = collapse(releases, release_identity)
    reject_confirmed_conflicts(releases)
    lifecycle = collapse(lifecycle, release_identity)
    releases.sort(key=lambda r: (r["provider"], r["date"] or "9999", r["model"], r["kind"], r["ref"]))
    lifecycle.sort(key=lambda r: (r["provider"], r["apiId"] or "", r["platform"], r["ref"]))
    families.sort(key=lambda f: (f["familyId"], f["batch"], f["ref"]))

    overrides_path = out / "coverage.overrides.json"
    if overrides_path.exists():
        coverage = apply_overrides(coverage, json.loads(overrides_path.read_text(encoding="utf-8")))
    coverage = {provider: coverage[provider] for provider in sorted(coverage)}

    versions = [version for family in families for version in family["versions"]]
    manifest = {
        "schemaVersion": 1,
        "importedAt": newest,
        "from": inputs,
        "counts": {
            "releases": counts(releases),
            "lifecycle": counts(lifecycle),
            "benchmarkVersions": counts(versions),
        },
        "dropped": report.dropped,
        "unknownValues": report.unknown,
        "summaries": summaries,
    }
    meta = {"schemaVersion": 1, "importedAt": newest}
    return {
        "releases.json": {**meta, "releases": releases},
        "lifecycle.json": {**meta, "lifecycle": lifecycle},
        "benchmark-families.json": {**meta, "families": families},
        "manifest.json": manifest,
        "coverage.json": {**meta, "surveyFrom": SURVEY_FROM, "providers": coverage},
    }


def serialise(document: dict) -> bytes:
    return (json.dumps(document, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    parser.add_argument("--from", dest="source", type=Path, default=DEFAULT_FROM)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)

    if not args.source.is_dir():
        if args.check:
            print("import-history: skipped: source directory absent")
            return 0
        print(f"import-history: source directory absent: {args.source}", file=sys.stderr)
        return 2
    try:
        documents = build(args.source, args.out)
    except ShapeError as error:
        print(f"import-history: {error}", file=sys.stderr)
        return 1

    if args.write:
        for name, document in documents.items():
            write_atomic(args.out / name, serialise(document))
        manifest = documents["manifest.json"]
        print(f"import-history: wrote {len(documents)} files to {args.out}")
        print(f"  counts: {json.dumps(manifest['counts'])}")
        if manifest["unknownValues"]:
            print(f"  unknown values: {len(manifest['unknownValues'])} (see manifest.json)")
        return 0

    stale = []
    for name, document in documents.items():
        path = args.out / name
        if not path.exists() or path.read_bytes() != serialise(document):
            stale.append(name)
    if stale:
        print(f"import-history --check: out of date: {', '.join(stale)}", file=sys.stderr)
        return 1
    print("import-history --check: clean")
    return 0


if __name__ == "__main__":
    sys.exit(main())
