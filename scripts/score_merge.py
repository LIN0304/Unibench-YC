"""Merge the score datasets the way the dashboard does (stdlib only).

A port of ``mergeScoreDatasets`` in src/lib/modelScores.ts, so the release
ledger sees the same model identities, release dates and report sources as
the Model Scores view. The rules are the same:

- files are read in name order (Vite's ``import.meta.glob`` order);
- a model keeps the first non-null ``releasedAt``; two different non-null
  dates for one model are a conflict and stop the build;
- a model, source or benchmark that changes identity between files is a
  conflict too;
- a benchmark's ``catalogIds`` are the union across files.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCORES = ROOT / "data/scores"


class MergeConflict(ValueError):
    """Two score files disagree about one identity."""


def load_datasets(directory: Path = SCORES) -> list[tuple[str, dict]]:
    return [
        (path.name, json.loads(path.read_text(encoding="utf-8")))
        for path in sorted(directory.glob("*.json"))
    ]


def merge(datasets: list[tuple[str, dict]]) -> dict:
    models: dict[str, dict] = {}
    benchmarks: dict[str, dict] = {}
    sources: dict[str, dict] = {}
    observations: dict[str, dict] = {}
    for name, dataset in datasets:
        for source in dataset.get("sources", []):
            old = sources.get(source["id"])
            if old and (old["url"] != source["url"] or old.get("publishedAt") != source.get("publishedAt")):
                raise MergeConflict(f"Source identity conflict: {source['id']} ({name})")
            sources[source["id"]] = {**source, "file": old["file"] if old else name}
        for model in dataset.get("models", []):
            old = models.get(model["id"])
            if old and (old["name"] != model["name"] or old["provider"] != model["provider"]):
                raise MergeConflict(f"Model identity conflict: {model['id']} ({name})")
            if old and old.get("releasedAt") and model.get("releasedAt") and old["releasedAt"] != model["releasedAt"]:
                raise MergeConflict(f"Model release date conflict: {model['id']} ({name})")
            merged = {**(old or {}), **model}
            merged["releasedAt"] = model.get("releasedAt") or (old or {}).get("releasedAt") or None
            # Which file first gave the date, so the ledger can cite it.
            if (old or {}).get("releasedAt"):
                merged["releasedAtFile"] = old["releasedAtFile"]
            elif model.get("releasedAt"):
                merged["releasedAtFile"] = name
            else:
                merged["releasedAtFile"] = None
            models[model["id"]] = merged
        for benchmark in dataset.get("benchmarks", []):
            old = benchmarks.get(benchmark["id"])
            if old and any(old[key] != benchmark[key] for key in ("name", "unit", "domain", "direction")):
                raise MergeConflict(f"Benchmark protocol conflict: {benchmark['id']} ({name})")
            catalog_ids = list(dict.fromkeys([*(old or {}).get("catalogIds", []), *benchmark.get("catalogIds", [])]))
            benchmarks[benchmark["id"]] = {**benchmark, "catalogIds": catalog_ids}
        for observation in dataset.get("observations", []):
            if observation["id"] in observations:
                raise MergeConflict(f"Duplicate score observation: {observation['id']} ({name})")
            observations[observation["id"]] = observation
    return {
        "models": list(models.values()),
        "benchmarks": list(benchmarks.values()),
        "sources": list(sources.values()),
        "observations": list(observations.values()),
    }


def merged_scores(directory: Path = SCORES) -> dict:
    return merge(load_datasets(directory))
