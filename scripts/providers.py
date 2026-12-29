"""Canonical model providers and ledger ids (stdlib only).

The one place the data pipeline turns a provider name into its canonical
key and a model that UniBench never listed into a stable ``ledger:`` id.
It is a port of the alias map in ``providerColor`` (src/lib/modelScores.ts):
the dashboard colours and names providers by these keys, so the history
importer, the release ledger and the availability monitor must use the same
ones, or a provider would split into two lanes.

Frozen after wave 0 of the cosmic redesign (docs/COSMIC.md): the importer
(U3) and the availability monitor (U4) import it read-only and must agree
on every ``ledger:`` id in the same wave. Later additions are U19's.
"""

from __future__ import annotations

import re
import unicodedata

# Canonical keys, as data/frontier/registry.json and data/scores/*.json
# spell them. Each has an ink in providerColor.
CANONICAL_PROVIDERS: tuple[str, ...] = (
    "Alibaba",
    "Anthropic",
    "DeepSeek",
    "Google",
    "Meta",
    "MiniMax",
    "Mistral AI",
    "Moonshot AI",
    "NVIDIA",
    "OpenAI",
    "SpaceXSI",
    "Tencent",
    "Thinking Machines Lab",
    "Xiaomi",
    "Z.ai",
)

# Other spellings seen in sources and batches, folded case-insensitively.
# xAI became SpaceXAI in July 2026 and SpaceXSI (SpaceX Super Intelligence) in
# October 2026; Zhipu is Z.ai; Qwen is Alibaba's model
# family, named as the model maker on third-party platforms.
ALIASES: dict[str, str] = {
    "xai": "SpaceXSI",
    "x.ai": "SpaceXSI",
    "spacexai": "SpaceXSI",
    "moonshot": "Moonshot AI",
    "moonshotai": "Moonshot AI",
    "zhipu": "Z.ai",
    "zhipu ai": "Z.ai",
    "zai": "Z.ai",
    "mistral": "Mistral AI",
    "qwen": "Alibaba",
    "alibaba cloud": "Alibaba",
    "google deepmind": "Google",
    "deepmind": "Google",
    "meta ai": "Meta",
    "nvidia": "NVIDIA",
    "thinking machines": "Thinking Machines Lab",
    "openai": "OpenAI",
}

# An id is never renamed: a company that changes its name keeps its old slug.
SLUGS = {"SpaceXSI": "spacexai"}

_BY_FOLD = {name.casefold(): name for name in CANONICAL_PROVIDERS}


def canonical_provider(name: str) -> str | None:
    """The canonical key for a provider name, or None when it is unknown.

    Unknown names are not guessed: the caller reports them, so a new
    provider is added here on purpose rather than appearing as a stray lane.
    """
    if not isinstance(name, str):
        return None
    folded = " ".join(name.split()).casefold()
    return _BY_FOLD.get(folded) or ALIASES.get(folded)


def provider_slug(provider: str) -> str:
    """Lowercase ASCII slug of a canonical provider: "Mistral AI" -> "mistral-ai"."""
    canonical = canonical_provider(provider)
    if canonical is None:
        raise ValueError(f"unknown provider: {provider!r}")
    return SLUGS.get(canonical) or _slug(canonical)


def _slug(text: str) -> str:
    ascii_text = (
        unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    )
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")
    return slug


def ledger_id(provider: str, api_id_or_slug: str) -> str:
    """The id of a model the catalog never listed: ``ledger:<provider>:<id>``.

    The API id is kept as the provider prints it, lowercased with spaces
    collapsed to hyphens (API ids are already lowercase in every source
    seen), so claude-3-haiku-20240307 becomes
    ``ledger:anthropic:claude-3-haiku-20240307``. A model with no API id
    passes a name, which is slugged the same way. Both U3 and U4 call this,
    so the same model gets the same id from either side.
    """
    if not isinstance(api_id_or_slug, str) or not api_id_or_slug.strip():
        raise ValueError("ledger_id needs an API id or a model slug")
    key = re.sub(r"\s+", "-", api_id_or_slug.strip().lower())
    key = re.sub(r"[^a-z0-9._/@:+-]", "-", key).strip("-")
    if not key:
        raise ValueError(f"no usable characters in {api_id_or_slug!r}")
    return f"ledger:{provider_slug(provider)}:{key}"


if __name__ == "__main__":
    for name in CANONICAL_PROVIDERS:
        print(f"{name}\t{provider_slug(name)}")
