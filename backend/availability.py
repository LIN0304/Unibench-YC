"""API availability: provider-doc adapters, the two-observation state machine and the seed.

Stdlib only, like the rest of backend/. Everything here is a pure function of its inputs so the
scheduled job, the local service and the tests all run the same code:

- adapters turn one fetched document into observations (`(documents, ctx) -> list[Observation]`).
  Each adapter asserts the layout it was written for and raises `LayoutError` when the page no
  longer has it. The caller treats that as a failed source, never as "no models listed";
- `reconcile()` compares observations with the committed rows and applies the two-observation
  rule (SPEC D-23): every change needs the same observation from two successful runs of the same
  source at least five hours apart. Rows are never removed;
- `seed_models()` builds the first rows from the sourced history (SPEC §7.4);
- `derive_status()` builds the small eager `status.json` from `models.json`.

Words a reader sees are not built here; `src/lib/availability.ts` owns them.
"""

from __future__ import annotations

import copy
import hashlib
import html
import json
import re
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

SCHEMA_VERSION = 1
STATUSES = ("available", "deprecated", "retired", "unlisted", "unknown", "not-applicable")
UNAVAILABLE = frozenset({"retired", "unlisted"})
SKU_KINDS = ("api", "restricted", "harness-config", "base-checkpoint", "internal-eval-config", "open-weights-only")
# A restricted SKU is still an API product (sold to vetted customers), so it can be checked.
CALLABLE_SKUS = frozenset({"api", "restricted"})
DATE_KINDS = ("exact", "not-before", "tba", "none")
# "unchecked": no source has said anything about the row yet (the monitor writes "monitor" when one does).
ORIGINS = ("monitor", "history-confirmed", "history-unverified", "migrated-apiLifecycle", "catalog", "unchecked")
ROLES = ("models-list", "lifecycle", "changelog", "machine")
FIRST_PARTY = "first-party-api"
MIN_GAP_HOURS = 5
STALE_AFTER_HOURS = 48
MASS_CHANGE_SHARE = 0.30
MASS_CHANGE_TOTAL = 10
# One ordinary retirement at a provider with three mapped models is 33%. The share rule exists to
# catch a redesign or an empty page, which moves many models at once, so it needs at least two.
MASS_CHANGE_MIN_FOR_SHARE = 2
SNIPPET_LIMIT = 300
RECENT_CHANGES = 50
# Newest first; the oldest entries drop off so models.json stays inside its 300 kB budget. Every
# confirmed change also keeps its own line, snippet and sha in history.jsonl.
MAX_EVIDENCE = 3
USER_AGENT = "UniBench-Availability-Monitor/1.0 (+https://github.com/LIN0304/Unibench-YC)"
# A last-supported date is stored only when the document itself uses one of these phrases.
LAST_SUPPORTED_PHRASE = re.compile(r"last (?:day of support|supported(?: date| day)?|available(?: date| day)?|day of availability)", re.I)

# The fields one observation may state. Comparison and application use only the stated ones.
STATED_FIELDS = ("status", "providerState", "deprecatedAt", "retirementDate", "retirementDateKind",
                 "retirementNotBefore", "lastSupportedDate", "replacement", "routesTo")


class LayoutError(ValueError):
    """The document no longer has the layout its adapter asserts; the source has failed this run."""


# --------------------------------------------------------------------------------------- text


MONTHS = {name: index for index, name in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"], 1)}
MONTHS.update({name[:3]: index for name, index in list(MONTHS.items())})
MONTHS["sept"] = 9
DATE_WORDS = r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? \d{1,2},? \d{4}"
ISO_DATE = r"\d{4}-\d{2}-\d{2}"


def parse_date(text):
    """`June 9, 2026`, `Jun 9 2026` or `2026-06-09` -> `2026-06-09`; anything else -> None.

    Dates are kept as the provider's calendar date, with no time zone conversion.
    """
    if not isinstance(text, str):
        return None
    value = text.strip().strip("`*").strip()
    match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", value)
    if match:
        year, month, day = (int(part) for part in match.groups())
    else:
        match = re.fullmatch(r"([A-Za-z]+)\.? (\d{1,2}),? (\d{4})", value)
        if not match or match.group(1).lower() not in MONTHS:
            return None
        month, day, year = MONTHS[match.group(1).lower()], int(match.group(2)), int(match.group(3))
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def snippet_of(text, limit=SNIPPET_LIMIT):
    """A verbatim excerpt of at most `limit` characters, cut on a word boundary."""
    value = re.sub(r"\s+", " ", text or "").strip()
    if len(value) <= limit:
        return value
    cut = value[:limit - 1]
    return (cut[:cut.rfind(" ")] if " " in cut else cut).rstrip(" ,;:") + "…"


def fold(api_id):
    return api_id.strip().casefold() if isinstance(api_id, str) else ""


# What an API id looks like. A history row's apiId field is sometimes a note instead ("(Llama 4
# Scout - id not seen)", "Lyrics Generation", "gpt-audio (variants)"); such a string can never be
# found on a page, so the monitor would read every check as a miss. The same rule as
# lifecycle_ids() in scripts/build-release-ledger.py, so identities and the ledger agree.
API_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/@:+-]*")
COLLECTIVE = re.compile(
    r"(?P<id>[A-Za-z0-9][A-Za-z0-9._/@:+-]*)\s*"
    r"(?:\((?:remaining\s+)?(?:snapshots?|variants?|family)\)|snapshots?|variants?)"
)


# Query parameters that say who was signed in or which campaign linked the page; never part of
# what the page says. "?authuser=6" in a cited link is the citer's browser session.
TRACKING_PARAMS = re.compile(r"^(?:authuser|utm_[a-z]+|gclid|fbclid)$")


def clean_url(url):
    if not isinstance(url, str) or "?" not in url:
        return url
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if not TRACKING_PARAMS.match(k)]
    return urlunsplit(parts._replace(query=urlencode(query)))


def is_api_id(text):
    return isinstance(text, str) and bool(API_ID.fullmatch(text))


def lifecycle_api_ids(text):
    """A lifecycle row's apiId field read as (API ids, sets, unreadable): "speech-2.6-hd /
    speech-02-hd" is two ids, "gpt-audio (variants)" is a set named after one id, and
    "(Llama 4 Scout - id not seen)" is no id at all. Only the first list can identify a row."""
    ids, sets, unread = [], [], []
    for part in re.split(r"\s+/\s+|\s*,\s*", (text or "").strip()):
        if API_ID.fullmatch(part):
            ids.append(part)
        elif COLLECTIVE.fullmatch(part):
            sets.append(COLLECTIVE.fullmatch(part)["id"])
        elif part:
            unread.append(part)
    return ids, sets, unread


def decode(document):
    body = document.get("body", b"")
    if isinstance(body, str):
        return body
    return body.decode("utf-8", errors="replace")


class _Tables(HTMLParser):
    """Tables, headings and plain text from an HTML page, with scripts and styles dropped."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self.headings, self.text_parts = [], [], []
        self._skip = 0
        self._stack = []          # open tables: {"heading", "rows", "row", "cell"}
        self._heading = None
        self._last_heading = ""

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "template"):
            self._skip += 1
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._heading = {"level": int(tag[1]), "id": dict(attrs).get("id"), "text": []}
        elif tag == "table":
            self._stack.append({"heading": self._last_heading, "rows": [], "row": None, "cell": None})
        elif tag == "tr" and self._stack:
            self._stack[-1]["row"] = []
        elif tag in ("td", "th") and self._stack and self._stack[-1]["row"] is not None:
            self._stack[-1]["cell"] = []
        elif tag in ("br", "p", "li", "div") and not self._skip:
            self.text_parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "template"):
            self._skip = max(0, self._skip - 1)
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6") and self._heading:
            text = " ".join("".join(self._heading["text"]).split())
            self.headings.append({**self._heading, "text": text, "offset": len(self.text_parts)})
            self._last_heading = text
            self._heading = None
        elif tag in ("td", "th") and self._stack and self._stack[-1]["cell"] is not None:
            table = self._stack[-1]
            table["row"].append(" ".join("".join(table["cell"]).split()))
            table["cell"] = None
        elif tag == "tr" and self._stack and self._stack[-1]["row"] is not None:
            table = self._stack[-1]
            if table["row"]:
                table["rows"].append(table["row"])
            table["row"] = None
        elif tag == "table" and self._stack:
            table = self._stack.pop()
            self.tables.append({"heading": table["heading"], "rows": table["rows"]})
        if tag in ("td", "th", "tr", "li", "p", "div", "h1", "h2", "h3", "h4") and not self._skip:
            self.text_parts.append(" ")

    def handle_data(self, data):
        if self._skip:
            return
        if self._heading is not None:
            self._heading["text"].append(data)
        if self._stack and self._stack[-1]["cell"] is not None:
            self._stack[-1]["cell"].append(data)
        self.text_parts.append(data)

    @property
    def text(self):
        return " ".join("".join(self.text_parts).split())


def parse_html(document):
    parser = _Tables()
    parser.feed(decode(document))
    parser.close()
    return parser


def markdown_tables(text):
    """Every pipe table in a Markdown document as {"heading", "header", "rows", "lines"}."""
    tables, heading, current = [], "", None
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("#"):
            heading = stripped.lstrip("#").strip()
        if stripped.startswith("|") and stripped.endswith("|"):
            cells = [cell.strip() for cell in stripped.strip("|").split("|")]
            if current is None:
                current = {"heading": heading, "header": cells, "rows": [], "lines": []}
            elif all(re.fullmatch(r":?-{3,}:?", cell) for cell in cells):
                continue
            else:
                current["rows"].append(cells)
                current["lines"].append(stripped)
        elif current is not None:
            tables.append(current)
            current = None
    if current is not None:
        tables.append(current)
    return tables


def observation(ctx, api_id, *, kind, status=None, snippet="", **fields):
    """One adapter claim about one API id. `kind` is `lifecycle` (explicit doc text) or `presence`."""
    return {
        "sourceId": ctx["sourceId"], "platform": ctx.get("platform", FIRST_PARTY),
        "apiId": api_id.strip().strip("`"), "kind": kind, "status": status,
        "providerState": fields.get("providerState"), "deprecatedAt": fields.get("deprecatedAt"),
        "retirementDate": fields.get("retirementDate"), "retirementDateKind": fields.get("retirementDateKind"),
        "retirementNotBefore": fields.get("retirementNotBefore"), "lastSupportedDate": fields.get("lastSupportedDate"),
        "replacement": fields.get("replacement"), "routesTo": fields.get("routesTo"),
        "snippet": snippet_of(snippet), "locator": fields.get("locator"),
    }


def retirement_cell(cell):
    """A retirement column value -> (kind, exact date, not-before date)."""
    value = (cell or "").strip().strip("`")
    if not value or value.upper() in ("N/A", "-", "—"):
        return "none", None, None
    lowered = value.lower()
    if lowered.startswith(("not sooner than", "no earlier than", "not before", "at earliest", "on or after")):
        found = re.search(DATE_WORDS + "|" + ISO_DATE, value)
        return "not-before", None, parse_date(found.group(0)) if found else None
    if lowered in ("to be announced", "tba", "tbd", "to be determined"):
        return "tba", None, None
    exact = parse_date(value)
    if exact:
        return "exact", exact, None
    found = re.search(DATE_WORDS + "|" + ISO_DATE, value)
    if found and parse_date(found.group(0)):
        return "exact", parse_date(found.group(0)), None
    raise LayoutError(f"unrecognised retirement cell: {value[:60]!r}")


def replacement_value(text):
    """A replacement cell: an API id when it is one token, otherwise the provider's words."""
    value = (text or "").strip().strip("`")
    if not value or value.upper() in ("N/A", "-", "—", "NONE"):
        return None
    if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/@-]*", value):
        return {"apiId": value, "modelId": None}
    return {"apiId": None, "modelId": None, "name": value}


def last_supported(text, api_id):
    """A last-supported date only when the document prints one next to this id; never inferred."""
    for sentence in re.split(r"(?<=[.!?])\s+|\n", text):
        if api_id in sentence and LAST_SUPPORTED_PHRASE.search(sentence):
            found = re.search(DATE_WORDS + "|" + ISO_DATE, sentence[LAST_SUPPORTED_PHRASE.search(sentence).end():])
            if found:
                return parse_date(found.group(0)), sentence
    return None, None


def require_hits(hits, ctx, *, minimum_share=0.5):
    """A presence page that names too few of the ids it is known to list has changed or is a
    client-rendered shell; that is a failed source, never a row of misses."""
    expected = [api_id for api_id in ctx.get("expectedApiIds", [])]
    if not expected:
        return
    found = {fold(hit["apiId"]) for hit in hits}
    present = sum(1 for api_id in expected if fold(api_id) in found)
    if present < max(1, int(len(expected) * minimum_share + 0.999)):
        raise LayoutError(f"only {present} of {len(expected)} listed ids found; the page layout changed or it is client-rendered")


# ------------------------------------------------------------------------------------ adapters


ANTHROPIC_STATUS_HEADER = ["api model name", "current state", "deprecated", "tentative retirement date"]
ANTHROPIC_HISTORY_HEADER = ["retirement date", "deprecated model", "recommended replacement"]
ANTHROPIC_STATES = {"active": "available", "legacy": "available", "deprecated": "deprecated", "retired": "retired"}


def anthropic_md(documents, ctx):
    """platform.claude.com model-deprecations.md: the "Model status" table plus the dated
    "Deprecation history" tables (replacements, and retired ids no longer in the status table)."""
    text = decode(documents[0])
    tables = markdown_tables(text)
    status = [t for t in tables if [c.lower() for c in t["header"]] == ANTHROPIC_STATUS_HEADER]
    if len(status) != 1 or not status[0]["rows"]:
        raise LayoutError("model-deprecations.md: the Model status table is missing or changed")
    history = {}
    for section in re.split(r"\n(?=### )", text):
        heading = section.splitlines()[0].lstrip("#").strip() if section.startswith("###") else ""
        announced = parse_date(heading.split(":", 1)[0]) if heading else None
        retired_note = re.search(r"(?:This model was|These models were) retired (" + DATE_WORDS + ")", section)
        for table in markdown_tables(section):
            if [c.lower() for c in table["header"]] != ANTHROPIC_HISTORY_HEADER:
                continue
            for cells, line in zip(table["rows"], table["lines"]):
                if len(cells) != 3:
                    raise LayoutError("model-deprecations.md: a history row lost its columns")
                api_id = cells[1].strip("`")
                history[api_id] = {"retirementDate": parse_date(cells[0]), "replacement": cells[2].strip("`") or None,
                                   "announced": announced, "retired": bool(retired_note), "line": line}
    observations, seen = [], set()
    for cells, line in zip(status[0]["rows"], status[0]["lines"]):
        if len(cells) != 4:
            raise LayoutError("model-deprecations.md: a Model status row lost its columns")
        api_id, state, deprecated, retirement = cells
        state_key = state.strip().lower()
        if state_key not in ANTHROPIC_STATES:
            raise LayoutError(f"model-deprecations.md: unknown state {state!r}")
        kind, exact, not_before = retirement_cell(retirement)
        past = history.get(api_id, {})
        supported, sentence = last_supported(text, api_id)
        observations.append(observation(
            ctx, api_id, kind="lifecycle", status=ANTHROPIC_STATES[state_key], snippet=line,
            providerState=state.strip(), deprecatedAt=parse_date(deprecated), retirementDate=exact,
            retirementDateKind=kind, retirementNotBefore=not_before, lastSupportedDate=supported,
            replacement={"apiId": past["replacement"], "modelId": None} if past.get("replacement") else None,
            locator="table:Model status"))
        seen.add(api_id)
    for api_id, past in history.items():
        if api_id in seen:
            continue
        observations.append(observation(
            ctx, api_id, kind="lifecycle", status="retired" if past["retired"] else "deprecated", snippet=past["line"],
            providerState="Retired" if past["retired"] else "Deprecated", deprecatedAt=past["announced"],
            retirementDate=past["retirementDate"], retirementDateKind="exact" if past["retirementDate"] else "none",
            replacement={"apiId": past["replacement"], "modelId": None} if past["replacement"] else None,
            locator="table:Deprecation history"))
    return observations


def anthropic_overview_md(documents, ctx):
    """models/overview.md: the "Claude API ID" and "Claude API alias" rows of the comparison table."""
    text = decode(documents[0])
    hits = []
    for table in markdown_tables(text):
        for cells, line in zip(table["rows"], table["lines"]):
            label = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", cells[0]).strip().lower() if cells else ""
            if label in ("claude api id", "claude api alias"):
                for cell in cells[1:]:
                    for api_id in re.findall(r"`([^`]+)`", cell):
                        hits.append(observation(ctx, api_id, kind="presence", status="available",
                                                snippet=f"{cells[0].strip()} | `{api_id}`", locator="table:Compare models"))
    if not any(o["locator"] for o in hits):
        raise LayoutError("models/overview.md: no Claude API ID row")
    return hits


STATE_HEADERS = ("status", "state", "lifecycle status", "lifecycle stage", "状态")


def html_lifecycle_table(documents, ctx, *, id_headers, date_headers, replacement_headers=(), deprecated_headers=(),
                         platform=None, past_means_retired=True, name="table"):
    """Shared engine for deprecation tables (Google, OpenAI, Mistral, Qwen, Vertex).

    The header must name an id column and a retirement or shutdown column, or the page changed.
    A shutdown date on or before the run date is the document saying the model is shut down
    (`past_means_retired`), which is the explicit doc evidence SPEC §6.4 asks for.
    """
    page = parse_html(documents[0])
    today = ctx.get("today")
    observations, matched = [], 0

    def column(header, names):
        for index, cell in enumerate(header):
            label = cell.strip().lower()
            if any(label == n or label.startswith(n) for n in names):
                return index
        return None

    for table in page.tables:
        if len(table["rows"]) < 2:
            continue
        header = table["rows"][0]
        id_col, date_col = column(header, id_headers), column(header, date_headers)
        if id_col is None or date_col is None:
            continue
        matched += 1
        replacement_col = column(header, replacement_headers) if replacement_headers else None
        deprecated_col = column(header, deprecated_headers) if deprecated_headers else None
        # providerState is the provider's own word, so it comes only from a status column the
        # table prints; a date column says when, not what the provider calls it.
        state_col = column(header, STATE_HEADERS)
        for cells in table["rows"][1:]:
            if len(cells) <= max(id_col, date_col):
                continue
            # API ids carry a hyphen (gpt-4-32k, gemini-2.0-flash, code-bison@002); display-name
            # words such as "Gemini" or "2.0" in the same cell never do.
            ids = list(dict.fromkeys(re.findall(r"(?<![\w.-])[a-z][a-z0-9._@/]*-[a-z0-9._@/-]*[a-z0-9](?![\w-])", cells[id_col])))
            if not ids:
                continue
            try:
                kind, exact, not_before = retirement_cell(cells[date_col])
            except LayoutError:
                kind, exact, not_before = "none", None, None
            replacement = cells[replacement_col].strip() if replacement_col is not None and len(cells) > replacement_col else ""
            status = "deprecated"
            if exact and today and exact <= today and past_means_retired:
                status = "retired"
            for api_id in ids:
                observations.append(observation(
                    ctx, api_id, kind="lifecycle", status=status, snippet=" | ".join(cells),
                    providerState=(cells[state_col].strip() or None) if state_col is not None and len(cells) > state_col else None,
                    deprecatedAt=parse_date(cells[deprecated_col]) if deprecated_col is not None and len(cells) > deprecated_col else None,
                    retirementDate=exact, retirementDateKind=kind, retirementNotBefore=not_before,
                    replacement=replacement_value(replacement),
                    locator=f"{name}:{table['heading'][:60]}"))
            if platform:
                for o in observations[-len(ids):]:
                    o["platform"] = platform
    if not matched:
        raise LayoutError(f"{ctx['sourceId']}: no table with an id column and a retirement column")
    return observations


def google_deprecations_html(documents, ctx):
    return html_lifecycle_table(documents, ctx, id_headers=("model", "model id", "model code"),
                                date_headers=("shutdown date", "shutdown", "retirement date", "discontinuation date"),
                                replacement_headers=("recommended replacement", "replacement"), deprecated_headers=("deprecation date",),
                                name="Gemini API deprecations")


def openai_deprecations_html(documents, ctx):
    return html_lifecycle_table(documents, ctx, id_headers=("model / system", "model", "deprecated model", "system"),
                                date_headers=("shutdown date", "shutdown"), replacement_headers=("recommended replacement", "replacement"),
                                name="OpenAI deprecations")


def mistral_lifecycle_html(documents, ctx):
    return html_lifecycle_table(documents, ctx, id_headers=("model", "api endpoint", "api name"),
                                date_headers=("retirement date", "retirement", "shutdown date"),
                                replacement_headers=("alternative model", "replacement", "recommended replacement"),
                                deprecated_headers=("deprecation date", "deprecation"), name="Mistral model lifecycle")


def qwen_deprecation_html(documents, ctx):
    return html_lifecycle_table(documents, ctx, id_headers=("model", "模型", "模型名称", "model name"),
                                date_headers=("下线时间", "下线日期", "停止服务时间", "retirement date", "shutdown date", "offline date"),
                                replacement_headers=("替代模型", "推荐替代模型", "replacement", "recommended replacement"),
                                name="Qwen model deprecation")


def vertex_model_versions_html(documents, ctx):
    return html_lifecycle_table(documents, ctx, id_headers=("model id", "model", "stable model version"),
                                date_headers=("retirement date", "discontinuation date"), replacement_headers=("recommended upgrade", "replacement"),
                                platform="vertex", name="Vertex AI model versions")


GOOGLE_SHUTDOWN = re.compile(
    r"\(\s*(?P<id>[a-z0-9][a-z0-9.\-]+)\s*\)\s+is deprecated and will be shut down on (?P<date>" + DATE_WORDS + r")"
    r"(?:;\s*migrate to (?P<replacement>.+?)(?: to avoid[^;]*?)?)?(?:\.\s|;|\.$)", re.I)


def google_shutdown_sentence(documents, ctx):
    """"<name> (<id>) is deprecated and will be shut down on <date>; migrate to <replacement>".

    The sentence is a schedule written in the future tense, so a passed date leaves the model
    deprecated until a deprecations page says it is shut down.
    """
    page = parse_html(documents[0])
    if "gemini" not in page.text.lower():
        raise LayoutError("Gemini page without any Gemini model text")
    observations = []
    for match in GOOGLE_SHUTDOWN.finditer(page.text):
        start = max(0, match.start() - 80)
        observations.append(observation(
            ctx, match.group("id"), kind="lifecycle", status="deprecated", snippet=page.text[start:match.end()],
            providerState="Deprecated", retirementDate=parse_date(match.group("date")), retirementDateKind="exact",
            replacement=replacement_value(match.group("replacement")),
            locator="warning sentence"))
    return observations


DEEPSEEK_LEGACY = re.compile(
    r"The legacy names? (?P<ids>[a-z0-9.\- ,and]+?) (?:is|are) still accepted, but the corresponding models? (?:has|have) been retired,"
    r" (?:their|its) requests are (?:served|routed) (?:by|to) (?:the )?(?P<target>[A-Za-z0-9.\-]+)(?: model)?", re.I)


def deepseek_pricing_text(documents, ctx):
    """api-docs.deepseek.com pricing: the MODEL row lists current ids; footnotes name retired
    legacy ids and the model that now serves them."""
    page = parse_html(documents[0])
    text = page.text
    match = re.search(r"\bMODEL\b(?P<row>.*?)\bBASE URL\b", text)
    if not match:
        raise LayoutError("DeepSeek pricing: the MODEL row is missing")
    observations = []
    for api_id in re.findall(r"\b(deepseek-[a-z0-9.\-]+)", match.group("row")):
        observations.append(observation(ctx, api_id, kind="presence", status="available",
                                        snippet="MODEL " + snippet_of(match.group("row"), 120), locator="table:Model Details"))
    if not observations:
        raise LayoutError("DeepSeek pricing: no model names in the MODEL row")
    for legacy in DEEPSEEK_LEGACY.finditer(text):
        ids = re.findall(r"deepseek-[a-z0-9.\-]+", legacy.group("ids"))
        for api_id in ids:
            observations.append(observation(
                ctx, api_id, kind="lifecycle", status="retired", snippet=legacy.group(0),
                providerState="Retired (legacy name accepted)", routesTo=legacy.group("target"), locator="footnote"))
    require_hits([o for o in observations if o["kind"] == "presence"], ctx)
    return observations


def tinker_json(documents, ctx):
    """tinker-docs models.json: the platform's stable machine-readable list (`tinker_id` per model)."""
    try:
        data = json.loads(decode(documents[0]))
    except json.JSONDecodeError as error:
        raise LayoutError(f"Tinker models.json is not JSON: {error}") from error
    rows = data.get("models") if isinstance(data, dict) else data
    if not isinstance(rows, list) or not rows or not all(isinstance(r, dict) and isinstance(r.get("tinker_id"), str) for r in rows):
        raise LayoutError("Tinker models.json: expected a list of objects with tinker_id")
    hits = [observation(ctx, row["tinker_id"], kind="presence", status="available",
                        snippet=json.dumps({k: row[k] for k in ("name", "tinker_id") if k in row}), locator="models.json")
            for row in rows]
    require_hits(hits, ctx)
    return hits


def tinker_retired_html(documents, ctx):
    """tinker-docs /tinker/models/: "Retired Models", one h3 per retirement date, ids in <code>."""
    source = decode(documents[0])
    start = re.search(r"<h2[^>]*>\s*Retired Models\s*</h2>", source)
    if not start:
        raise LayoutError("Tinker models page: no Retired Models section")
    rest = source[start.end():]
    end = re.search(r"<h2[\s>]|</article>", rest)
    section = rest[:end.start()] if end else rest
    observations = []
    for heading, body in re.findall(r"<h3[^>]*>(.*?)</h3>(.*?)(?=<h3|\Z)", section, flags=re.S):
        retired_on = parse_date(re.sub(r"<[^>]+>", "", heading).strip())
        if not retired_on:
            raise LayoutError(f"Tinker retired section: undated group {heading[:40]!r}")
        for item in re.findall(r"<li>(.*?)</li>", body, flags=re.S):
            plain = html.unescape(re.sub(r"<[^>]+>", "", item))
            for api_id in re.findall(r"<code>(.*?)</code>", item):
                observations.append(observation(
                    ctx, html.unescape(api_id), kind="lifecycle", status="retired",
                    snippet=f"Retired Models · {re.sub('<[^>]+>', '', heading).strip()} · {plain.strip()}",
                    providerState="Retired", retirementDate=retired_on, retirementDateKind="exact", locator="Retired Models"))
    if not observations:
        raise LayoutError("Tinker retired section has no ids")
    return observations


# MiniMax ids carry a hyphen and a digit (MiniMax-M2.5, speech-2.6-turbo, Music-3.0); "T2A" or
# "Speech Recognition" in the same first column are product names, not ids.
MINIMAX_ID = re.compile(r"(?<![\w.+-])[A-Za-z][A-Za-z0-9.+]*-[A-Za-z0-9.+-]*\d[A-Za-z0-9.+-]*(?![\w+-])")


def minimax_html(documents, ctx):
    """platform.minimax.io pay-as-you-go: "Legacy Models" tables and "(Discontinued)" markers.

    MiniMax uses Discontinued for "closed to new users; existing paying users continue", so it is
    read as deprecated, never as retired. A row in the Legacy Models table is a listing, not a
    statement: "legacy" does not say the model is not deprecated, so it is a presence hit (with the
    Legacy term kept), and it can never walk a deprecation the history confirmed back to available.
    """
    page = parse_html(documents[0])
    text = page.text
    if "Legacy Models" not in text and "(Discontinued)" not in text:
        raise LayoutError("MiniMax pricing: neither a Legacy Models table nor a Discontinued marker")
    # "Legacy Models" is an accordion title, not a heading, so its tables are found by block.
    legacy_ids = set()
    for block in re.findall(r"<details\b.*?</details>", decode(documents[0]), flags=re.S):
        summary = re.search(r"<summary\b.*?</summary>", block, flags=re.S)
        if summary and "Legacy Models" in summary.group(0):
            for table in parse_html({"body": block}).tables:
                for cells in table["rows"][1:]:
                    legacy_ids.update(i.lower() for i in MINIMAX_ID.findall(cells[0] if cells else ""))
    observations, seen = [], set()
    for table in page.tables:
        for cells in table["rows"][1:]:
            if not cells:
                continue
            for api_id in MINIMAX_ID.findall(cells[0]):
                if api_id.lower() in seen:
                    continue
                seen.add(api_id.lower())
                discontinued = "(Discontinued)" in cells[0]
                legacy = api_id.lower() in legacy_ids
                observations.append(observation(
                    ctx, api_id, kind="lifecycle" if discontinued else "presence",
                    status="deprecated" if discontinued else "available", snippet=" | ".join(cells),
                    providerState="Discontinued" if discontinued else ("Legacy" if legacy else None),
                    retirementDateKind="tba" if discontinued else None, locator=f"table:{table['heading'][:40]}"))
    for match in re.finditer(r"([A-Za-z][A-Za-z0-9.+]*-[A-Za-z0-9.+\-]*\d[A-Za-z0-9.+\-]*) \(Discontinued\)", text):
        if match.group(1).lower() not in seen:
            seen.add(match.group(1).lower())
            observations.append(observation(ctx, match.group(1), kind="lifecycle", status="deprecated",
                                            snippet=text[max(0, match.start() - 40):match.end() + 120],
                                            providerState="Discontinued", retirementDateKind="tba", locator="Discontinued marker"))
    require_hits(observations, ctx)
    return observations


XAI_RETIREMENT = re.compile(
    r"`?(?P<id>grok-[a-z0-9.\-]+)`?[^.\n]{0,120}?(?:is deprecated and reaches end of life|will be (?:retired|deprecated)|reaches end of life|will be shut down)"
    r"[^.\n]*?(?:on|by) (?P<date>" + DATE_WORDS + ")", re.I)


def xai_migration_md(documents, ctx):
    """docs.x.ai release-notes.md: deprecation and end-of-life sentences that name a grok id and a date."""
    text = decode(documents[0])
    if "grok" not in text.lower():
        raise LayoutError("xAI release notes without any grok model")
    observations = []
    for match in XAI_RETIREMENT.finditer(text):
        when = parse_date(match.group("date"))
        sentence = text[max(0, match.start() - 40):match.end() + 80]
        observations.append(observation(
            ctx, match.group("id"), kind="lifecycle", status="deprecated", snippet=sentence,
            # The sentence's verb varies ("will be retired", "reaches end of life"), so no term is quoted.
            providerState=None, retirementDate=when, retirementDateKind="exact" if when else "none", locator="release notes"))
    # The sentences are schedules, so a passed date waits for an explicit "retired" statement.
    return observations


def id_pattern(api_id):
    """A regex that finds api_id printed as a whole id, never as part of a longer one.

    Ids grow by dot versions ("MiniMax-M2" -> "MiniMax-M2.5", "gpt-image-1" -> "gpt-image-1.5")
    and by a trailing '+' ("Music-2.5" -> "Music-2.5+"), so a '+', or a '.' followed by another
    id character, continues the id and is not a boundary; otherwise the longer id would count as
    printing the shorter one and the shorter row could never be missed. A '.' that ends a
    sentence ("... use MiniMax-M2.") is still a boundary.
    """
    return r"(?<![A-Za-z0-9._-])" + re.escape(api_id) + r"(?!\.?[A-Za-z0-9_+-])"


def presence(documents, ctx):
    """Is each mapped API id printed on the page? Produces `available` hits only; a missing id is
    a miss that reconcile() counts, and this adapter never says retired."""
    raw = decode(documents[0])
    anchor = (ctx.get("layout") or {}).get("anchor")
    if anchor and anchor not in raw:
        raise LayoutError(f"{ctx['sourceId']}: section anchor {anchor!r} not found")
    page_text = parse_html(documents[0]).text if "<" in raw[:2000] else raw
    hits = []
    for api_id in ctx.get("mappedApiIds", []):
        found = re.search(id_pattern(api_id), page_text, flags=re.I)
        if found:
            hits.append(observation(ctx, api_id, kind="presence", status="available",
                                    snippet=page_text[max(0, found.start() - 60):found.end() + 60], locator="presence"))
    require_hits(hits, ctx)
    return hits


def printed_ids(documents, api_ids):
    """The ids, folded, that a fetched page prints anywhere: in a table, a list, a notice or a
    sentence, or in its markup.

    An adapter reads the parts of a page that state a status (a lifecycle table, a Discontinued
    marker). A page can still name an id elsewhere, e.g. MiniMax's pay-as-you-go page names its
    free music APIs only in a notice ("will be discontinued"). Such an id is on the page, so it is
    not absent, and a miss must never be counted for it (SPEC 6.4: a miss is an id absent from a
    models-list page). A mention says nothing about status, so it never makes a row available.
    """
    raw = decode(documents[0])
    text = parse_html(documents[0]).text if "<" in raw[:2000] else raw
    found = set()
    for api_id in api_ids:
        pattern = id_pattern(api_id)
        if re.search(pattern, text, flags=re.I) or re.search(pattern, raw, flags=re.I):
            found.add(fold(api_id))
    return found


ADAPTERS = {
    "anthropic_md": (anthropic_md, 1),
    "anthropic_overview_md": (anthropic_overview_md, 1),
    "google_deprecations_html": (google_deprecations_html, 1),
    "google_shutdown_sentence": (google_shutdown_sentence, 1),
    "openai_deprecations_html": (openai_deprecations_html, 1),
    "openai_models_presence": (presence, 1),
    "vertex_model_versions_html": (vertex_model_versions_html, 1),
    "deepseek_pricing_text": (deepseek_pricing_text, 1),
    "qwen_deprecation_html": (qwen_deprecation_html, 1),
    "mistral_lifecycle_html": (mistral_lifecycle_html, 1),
    "tinker_json": (tinker_json, 1),
    "tinker_retired_html": (tinker_retired_html, 1),
    "minimax_html": (minimax_html, 1),
    "xai_models_presence": (presence, 1),
    "xai_migration_md": (xai_migration_md, 1),
    "meta_models_presence": (presence, 1),
    "presence": (presence, 1),
}


def run_adapter(name, documents, ctx):
    if name not in ADAPTERS:
        raise LayoutError(f"no adapter named {name!r}")
    function, _ = ADAPTERS[name]
    result = function(documents, ctx)
    for item in result:
        if item["status"] not in ("available", "deprecated", "retired"):
            raise LayoutError(f"adapter {name} produced status {item['status']!r}")
    return result


# ------------------------------------------------------------------------------- reconciliation


def now_iso(moment=None):
    moment = moment or datetime.now(timezone.utc)
    return moment.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_time(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try:
            parsed = datetime.fromisoformat(value + "T00:00:00+00:00")
        except ValueError:
            return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def stated(obs):
    """The fields an observation actually asserts (None means the page did not say)."""
    fields = {"status": obs["status"]}
    for key in STATED_FIELDS[1:]:
        value = obs.get(key)
        if value is None:
            continue
        if key == "retirementDateKind" and value == "none" and not obs.get("retirementDate"):
            continue
        fields[key] = value
    if fields.get("retirementDateKind") == "exact" and "retirementNotBefore" not in fields:
        fields["retirementNotBefore"] = None
    if fields.get("retirementDateKind") in ("not-before", "tba") and "retirementDate" not in fields:
        fields["retirementDate"] = None
    return fields


def comparable(field, value):
    """The part of a field that carries meaning: a replacement is its API id (or its name when the
    page gives only a name); the model id the seed resolved it to is ours, not the page's."""
    if field == "replacement" and isinstance(value, dict):
        return fold(value.get("apiId") or value.get("name") or "") or None
    if field == "routesTo" and isinstance(value, str):
        return fold(value)
    if isinstance(value, dict):
        return {k: v for k, v in value.items() if v is not None}
    return value


def differences(row, fields):
    return {key: value for key, value in fields.items() if comparable(key, row.get(key)) != comparable(key, value)}


def fingerprint(fields):
    return hashlib.sha256(json.dumps(fields, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


def evidence_entry(result, obs, run_at):
    document = result.get("document") or {}
    entry = {
        "sourceId": result["sourceId"], "url": document.get("url"), "finalUrl": document.get("finalUrl"),
        "sha256": document.get("sha256"), "rawPath": document.get("rawPath"), "checkedAt": run_at,
        "adapter": result.get("adapter"), "adapterVersion": result.get("adapterVersion"),
        # A miss quotes nothing, and claims nothing it did not see: the monitor keeps no record
        # that this source ever printed the id, only that this fetch does not.
        "snippet": obs["snippet"] if obs else "The id is not printed anywhere on this page.",
    }
    for field in ("finalUrl", "rawPath"):
        if entry[field] is None or (field == "finalUrl" and entry[field] == entry["url"]):
            entry.pop(field)
    return entry


def candidate_for(row, obs, *, models_list, misses):
    """What this source says the row should be now, or None when it says nothing about it."""
    status = row["status"]
    if obs is None:
        if models_list and misses and status in ("available", "deprecated"):
            return {"status": "unlisted"}, "miss"
        return None, None
    if obs["kind"] == "presence":
        if status in ("unknown", "unlisted"):
            fields = {"status": "available"}
            if obs.get("providerState"):
                fields["providerState"] = obs["providerState"]
            return fields, "presence"
        return {"status": status}, "presence"
    return stated(obs), "lifecycle"


def reconcile(models_doc, identities, results, pending, *, run_id, now, allow_reversal=()):
    """Apply one run's successful observations to the committed rows under the two-observation rule.

    `results` maps a source id to {"sourceId", "ok", "role", "misses", "observations", "document",
    "adapter", "adapterVersion"}. A failed source (`ok` false) touches nothing: its rows keep their
    status, and its pending entries neither advance nor clear (a failure is never a miss).
    Returns new rows, the new pending state, the confirmed changes and the issues to file.
    """
    run_at = now_iso(now)
    models = copy.deepcopy(models_doc)
    rows = {row["key"]: row for row in models["models"]}
    pending = copy.deepcopy(pending or {})
    confirmed, issues, held = [], [], []
    by_source = {}
    for identity in identities:
        for source_id in identity.get("sourceIds", []):
            by_source.setdefault(source_id, []).append(identity)
    for key, entry in list(pending.items()):
        # A confirmed change stays pending until the commit lands: a run whose commit step never
        # ran (a failing test, a rejected push) confirms it again next time instead of losing it.
        # Once the committed row says what the entry says, the entry is done.
        row = rows.get(entry.get("key"))
        if entry.get("confirmedRunId") and (row is None or not differences(row, entry["changes"])):
            pending.pop(key)
    for source_id, result in sorted(results.items()):
        if not result.get("ok"):
            continue
        index = {}
        for obs in result.get("observations", []):
            index.setdefault((obs["platform"], fold(obs["apiId"])), obs)
        for identity in by_source.get(source_id, []):
            if identity["skuKind"] not in CALLABLE_SKUS or not identity.get("apiIds"):
                continue
            row = rows.get(identity["key"])
            if row is None:
                continue
            obs = next((index.get((identity["platform"], fold(a["id"]))) for a in identity["apiIds"]
                        if index.get((identity["platform"], fold(a["id"])))), None)
            # An id the page prints outside the parts the adapter reads (a notice, a sentence) is
            # not absent: it is neither a hit nor a miss, and it clears a pending miss the way a
            # hit does, because the id is back on the page.
            mentioned = result.get("mentioned") or set()
            if obs is None and any(fold(a["id"]) in mentioned for a in identity["apiIds"]):
                key = f"{identity['key']}|{source_id}"
                if pending.get(key, {}).get("how") == "miss" and not pending[key].get("confirmedRunId"):
                    pending.pop(key)
                continue
            # An id the page could never print (a note left in place of an id) is never missed.
            can_miss = result.get("misses", True) and all(is_api_id(a["id"]) for a in identity["apiIds"])
            fields, how = candidate_for(row, obs, models_list=result.get("role") == "models-list", misses=can_miss)
            if fields is None:
                continue
            key = f"{identity['key']}|{source_id}"
            changes = differences(row, fields)
            if not changes:
                pending.pop(key, None)
                if obs and obs["kind"] == "lifecycle" and not any(e.get("sourceId") == source_id for e in row.get("evidence", [])):
                    # The first explicit statement by a monitor source is recorded once, as evidence;
                    # later agreeing sightings write nothing, so a quiet run changes only checks.json.
                    # Presence hits stay in checks.json: "listed" is a fact about the page.
                    row["evidence"] = [evidence_entry(result, obs, run_at), *row.get("evidence", [])][:MAX_EVIDENCE]
                    row["firstSeen"] = row.get("firstSeen") or run_at
                    row["lastSeen"] = run_at
                    row["lastCheckedAt"] = run_at
                continue
            mark = fingerprint(changes)
            first = pending.get(key)
            if not first or first["fingerprint"] != mark:
                pending[key] = {"key": identity["key"], "sourceId": source_id, "fingerprint": mark, "changes": changes,
                                "how": how, "firstRunId": run_id, "firstAt": run_at,
                                "evidence": evidence_entry(result, obs, run_at)}
                continue
            if first["firstRunId"] == run_id or first.get("confirmedRunId") == run_id:
                continue
            gap = now - parse_time(first["firstAt"])
            if gap < timedelta(hours=MIN_GAP_HOURS):
                continue
            leaving = row["status"] in UNAVAILABLE and changes.get("status", row["status"]) != row["status"]
            if leaving and identity["key"] not in allow_reversal:
                held.append(identity["key"])
                issues.append({"title": "availability-reinstate-review",
                               "body": f"{identity['key']} was seen as {changes.get('status')} by {source_id} in runs "
                                       f"{first['firstRunId']} and {run_id}; it stays {row['status']} until a dispatch "
                                       f"sets allow_reversal: {identity['key']}."})
                continue
            confirmed.append({"key": identity["key"], "sourceId": source_id, "from": row["status"],
                              "to": changes.get("status", row["status"]), "changes": changes,
                              "runIds": [first["firstRunId"], run_id], "firstAt": first["firstAt"],
                              "evidence": evidence_entry(result, obs, run_at), "how": how, "pendingKey": key})
            first["confirmedRunId"] = run_id
    confirmed = one_change_per_row(confirmed, pending, issues)
    return {"models": models, "pending": pending, "confirmed": confirmed, "issues": issues, "held": held, "runAt": run_at}


# What a confirmation rests on, strongest first: a page that states the status beats a list that
# shows the id, which beats a list that no longer shows it.
EVIDENCE_RANK = {"lifecycle": 0, "presence": 1, "miss": 2}


def one_change_per_row(confirmed, pending, issues):
    """At most one confirmed change per row per run.

    Two sources can confirm different things about one row in the same run, e.g. a deprecations
    page that says "retired" and a models list that no longer shows the id. Applied one after the
    other, the second would overwrite the first and could even walk the row out of `retired`
    without the reversal guard. An explicit statement wins over a miss; two explicit statements
    that disagree apply neither and ask a human. The changes left out stop being pending.
    """
    by_key = {}
    for change in confirmed:
        by_key.setdefault(change["key"], []).append(change)
    kept = []
    for key, changes in by_key.items():
        if len(changes) == 1:
            kept.append(changes[0])
            continue
        changes.sort(key=lambda c: (EVIDENCE_RANK.get(c["how"], 3), c["sourceId"]))
        best = changes[0]
        rivals = [c for c in changes[1:] if c["how"] == best["how"] and c["to"] != best["to"]]
        if rivals:
            issues.append({"title": f"availability-sources-disagree: {key}",
                           "body": "; ".join(f"{c['sourceId']} says {c['to']} (runs {', '.join(c['runIds'])})" for c in changes)
                                   + ". Nothing was applied; the pending observations are kept."})
            for change in changes:
                pending.get(change["pendingKey"], {}).pop("confirmedRunId", None)
            continue
        kept.append(best)
        for change in changes[1:]:
            pending.pop(change["pendingKey"], None)
    return kept


def circuit_breaker(confirmed, identities, *, allow_mass_change=()):
    """Providers whose confirmed status changes this run look like a redesign, not news."""
    mapped, changed = {}, {}
    for identity in identities:
        if identity["skuKind"] in CALLABLE_SKUS and identity.get("apiIds") and identity.get("sourceIds"):
            mapped[identity["provider"]] = mapped.get(identity["provider"], 0) + 1
    provider_of = {identity["key"]: identity["provider"] for identity in identities}
    # One count per model, however many sources confirmed it.
    status_changes = {change["key"] for change in confirmed if change["from"] != change["to"]}
    for key in sorted(status_changes):
        provider = provider_of.get(key, "?")
        changed[provider] = changed.get(provider, 0) + 1
    tripped = []
    for provider, count in sorted(changed.items()):
        if provider in allow_mass_change:
            continue
        total = mapped.get(provider, 0) or 1
        if count >= MASS_CHANGE_MIN_FOR_SHARE and count / total > MASS_CHANGE_SHARE:
            tripped.append({"provider": provider, "changes": count, "mapped": total})
    allowed_total = sum(count for provider, count in changed.items() if provider not in allow_mass_change)
    if allowed_total > MASS_CHANGE_TOTAL and not tripped:
        tripped.append({"provider": "all", "changes": allowed_total, "mapped": sum(mapped.values())})
    return tripped


def apply_confirmed(models_doc, confirmed, *, run_at):
    """Write confirmed changes into the rows; returns the history lines to append."""
    rows = {row["key"]: row for row in models_doc["models"]}
    lines = []
    for change in confirmed:
        row = rows[change["key"]]
        before = row["status"]
        for field, value in change["changes"].items():
            row[field] = value
        if change["changes"].get("status") == "unlisted":
            # Nothing about the date is invented for a model that simply stopped being listed.
            row["lastSupportedDate"] = None
        if before != row["status"]:
            row["statusSince"] = change["firstAt"]
        evidence = [e for e in row.get("evidence", []) if e.get("sourceId") != change["sourceId"]]
        row["evidence"] = [change["evidence"], *evidence][:MAX_EVIDENCE]
        row["origin"] = "monitor"
        row["lastCheckedAt"] = run_at
        if row["status"] != "unlisted":
            row["lastSeen"] = run_at
        row["firstSeen"] = row.get("firstSeen") or change["firstAt"]
        entry = {"at": run_at, "from": before, "to": row["status"], "sourceId": change["sourceId"], "runIds": change["runIds"]}
        if set(change["changes"]) - {"status"}:
            entry["fields"] = sorted(set(change["changes"]) - {"status"})
        row.setdefault("history", []).append(entry)
        lines.append({"at": run_at, "key": row["key"], "from": before, "to": row["status"], "sourceId": change["sourceId"],
                      "runIds": change["runIds"], "sha256": change["evidence"].get("sha256"),
                      "snippet": change["evidence"].get("snippet"), "rawPath": change["evidence"].get("rawPath")})
        models_doc.setdefault("recentChanges", []).insert(0, {
            "at": run_at, "key": row["key"], "modelId": row.get("modelId"), "provider": row["provider"],
            "platform": row["platform"], "apiId": (row.get("apiIds") or [None])[0], "from": before, "to": row["status"],
            "retirementDate": row.get("retirementDate"), "retirementDateKind": row.get("retirementDateKind"),
            "url": change["evidence"].get("url"), "sourceId": change["sourceId"]})
    models_doc["recentChanges"] = models_doc.get("recentChanges", [])[:RECENT_CHANGES]
    return lines


# --------------------------------------------------------------------------------- derivations


STATUS_COLUMNS = ("key", "modelId", "catalogModelId", "provider", "platform", "skuKind", "apiIds", "status", "providerState",
                  "deprecatedAt", "retirementDate", "retirementDateKind", "retirementNotBefore", "lastSupportedDate",
                  "replacement", "routesTo", "conflict", "statusSince", "lastCheckedAt", "firstEvidenceUrl", "origin")
# Columns stored as an index into `tables`, because the same few strings repeat on every row.
STATUS_TABLES = ("provider", "platform", "skuKind", "origin", "firstEvidenceUrl")
# Rows kept whole in models.json even when empty; every other null is left out of the file.
REQUIRED_ROW_FIELDS = ("key", "provider", "platform", "skuKind", "apiIds", "status", "retirementDateKind", "origin", "evidence", "history")


def status_row(row):
    """One row of status.json: the SPEC §6.1 fields, with three loss-free shortenings that keep the
    eager file under its 60 kB budget (src/lib/availability.ts reverses them):
    modelId is null when it is `ledger:` + key, catalogModelId is `true` when it equals modelId,
    apiIds is null when it is exactly the key's id part. Two fields are reduced on purpose:
    providerState keeps the provider's term without its parenthesis (verbatim text is in
    models.json), and replacement and conflict keep only the API id and the source links."""
    evidence = row.get("evidence") or []
    values = []
    for column in STATUS_COLUMNS:
        value = row.get(column)
        if column == "modelId" and value == "ledger:" + row["key"]:
            value = None
        elif column == "catalogModelId" and value is not None and value == row.get("modelId"):
            value = True
        elif column == "apiIds" and value == [row["key"].split(":", 1)[1]]:
            value = None
        elif column == "providerState" and value:
            value = re.split(r" \(|:", value, maxsplit=1)[0].strip()
        elif column == "replacement" and isinstance(value, dict):
            value = value.get("apiId")
        elif column == "conflict" and isinstance(value, dict):
            value = value.get("sources") or []
        elif column == "firstEvidenceUrl":
            value = evidence[0].get("url") if evidence else None
        elif column == "retirementDateKind" and value == "none":
            value = None
        elif column == "skuKind" and value == "api":
            value = None
        values.append(value)
    return values


def derive_status(models_doc):
    """The compact, eager file the site imports: no snippets and no history (SPEC §6.1)."""
    tables = {name: [] for name in STATUS_TABLES}
    rows = []
    for row in models_doc["models"]:
        values = status_row(row)
        for index, column in enumerate(STATUS_COLUMNS):
            if column in tables and values[index] is not None:
                table = tables[column]
                if values[index] not in table:
                    table.append(values[index])
                values[index] = table.index(values[index])
        while values and values[-1] is None:
            values.pop()
        rows.append(values)
    return {"schemaVersion": SCHEMA_VERSION, "builtAt": models_doc["builtAt"], "seededAt": models_doc.get("seededAt"),
            "platformScopes": models_doc.get("platformScopes", {}), "columns": list(STATUS_COLUMNS), "tables": tables, "rows": rows}


def expand_status(status_doc):
    """status.json back to whole rows (the reverse of derive_status; src/lib/availability.ts mirrors it)."""
    columns, tables = status_doc["columns"], status_doc["tables"]
    rows = []
    for values in status_doc["rows"]:
        row = {column: (values[index] if index < len(values) else None) for index, column in enumerate(columns)}
        for column in STATUS_TABLES:
            if row.get(column) is not None:
                row[column] = tables[column][row[column]]
        row["modelId"] = row["modelId"] or ("ledger:" + row["key"] if row["platform"] == FIRST_PARTY and not row["catalogModelId"] else None)
        if row["catalogModelId"] is True:
            row["catalogModelId"] = row["modelId"]
        if row["apiIds"] is None:
            row["apiIds"] = [row["key"].split(":", 1)[1]]
        row["skuKind"] = row["skuKind"] or "api"
        row["retirementDateKind"] = row["retirementDateKind"] or "none"
        rows.append(row)
    return rows


def stale_sources(checks, provider, platform, now):
    """Enabled sources for this provider and platform that have failed for over 48 hours."""
    found = []
    for source_id, entry in (checks.get("sources") or {}).items():
        if entry.get("provider") != provider or entry.get("platform") != platform or not entry.get("enabled"):
            continue
        if entry.get("status") != "error":
            continue
        since = parse_time(entry.get("lastSuccessAt")) or parse_time(entry.get("failingSince"))
        if since and now - since > timedelta(hours=STALE_AFTER_HOURS):
            found.append(source_id)
    return found


def slim_row(row):
    return {key: value for key, value in row.items() if value is not None or key in REQUIRED_ROW_FIELDS}


def dump_rows_json(document, rows_key, *, slim=False):
    """Pretty enough to diff (one row per line) and small enough to stay inside the data budgets."""
    head = {k: v for k, v in document.items() if k != rows_key}
    lines = ["{"]
    for key, value in head.items():
        lines.append(f"  {json.dumps(key)}: {json.dumps(value, ensure_ascii=False, separators=(',', ':'))},")
    lines.append(f"  {json.dumps(rows_key)}: [")
    rows = document[rows_key]
    for index, row in enumerate(rows):
        row = slim_row(row) if slim else row
        lines.append("    " + json.dumps(row, ensure_ascii=False, separators=(",", ":")) + ("," if index < len(rows) - 1 else ""))
    lines.append("  ]")
    lines.append("}")
    return "\n".join(lines) + "\n"


def dump_models(models_doc):
    """models.json with rows last, so recentChanges and the policy stay at the top of the file."""
    ordered = {k: v for k, v in models_doc.items() if k != "models"}
    ordered["models"] = models_doc["models"]
    return dump_rows_json(ordered, "models", slim=True)


def dump_json(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def status_from_lifecycle(row, build_date):
    """SPEC §7.4: the status a confirmed history lifecycle row implies on the build date.

    Returns (status, statusSince) or (None, None) when the row states no lifecycle at all (a news
    item that only adds context, for instance).
    """
    state = (row.get("providerState") or "").strip()
    lowered = state.lower()
    kind, retirement = row.get("retirementDateKind"), row.get("retirementDate")
    if kind == "exact" and retirement and retirement <= build_date:
        return "retired", retirement
    if kind == "exact" and retirement:
        return "deprecated", row.get("deprecationDate") or row.get("verification", {}).get("checkedOn")
    if lowered.startswith(("retired", "shut down", "removed")):
        return "retired", row.get("retirementNotBefore") or row.get("verification", {}).get("checkedOn")
    if lowered.startswith(("deprecat", "discontinu", "scheduled retirement")) or row.get("deprecationDate"):
        return "deprecated", row.get("deprecationDate") or row.get("verification", {}).get("checkedOn")
    if lowered.startswith(("active", "legacy", "available", "superseded")):
        return "available", row.get("verification", {}).get("checkedOn")
    return None, None
