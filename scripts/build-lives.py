#!/usr/bin/env python3
"""Write data/history/lives.json: how long models lived.

One line for each language model its maker has switched off in its own API:
its first day (data/releases/since-chatgpt.json) and its last one
(data/history/lifecycle.json). Only an exact, passed and confirmed last day
counts; where a model has several, the last of them. One with a version still
running is alive.

Usage: python3 scripts/build-lives.py [--check]
"""
import json
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "data/history/lives.json"
# Sizes, pictures, voices and tools lived beside the model they belong to.
BESIDE = re.compile(r"mini|nano|\d+b\b|fast|code|vision|realtime|image|sora", re.I)


def plain(name):
    return re.sub(r"[^a-z0-9.]", "", re.sub(r"\(.*?\)", "", name.lower()))


def build():
    history = json.loads((ROOT / "data/history/lifecycle.json").read_text("utf8"))
    since = json.loads((ROOT / "data/releases/since-chatgpt.json").read_text("utf8"))
    born = {}
    for line in since["releases"]:
        day, maker, name = line.split("|")[:3]
        if len(day) == 10:
            born.setdefault(plain(name), (day, maker, name))
    gone, alive = {}, set()
    for row in history["lifecycle"]:
        last, state = row["retirementDate"], row["providerState"] or ""
        key = plain(row["model"])
        if not state.startswith("Retired"):
            alive.add(key)
        if row["retirementDateKind"] != "exact" or not state.startswith("Retired"):
            continue
        if last <= history["importedAt"] and key in born:
            if not BESIDE.search(born[key][2]):
                gone[key] = max(gone.get(key, (last, "")), (last, row["sourceUrl"]))
    lives = [
        {"name": name, "maker": maker, "from": first, "to": gone[key][0], "source": gone[key][1]}
        for key, (first, maker, name) in born.items()
        if key in gone.keys() - alive and date.fromisoformat(gone[key][0]) > date.fromisoformat(first)
    ]
    lives.sort(key=lambda one: (one["from"], one["name"]))
    return json.dumps({"checkedAt": history["importedAt"], "lives": lives}, indent=2, ensure_ascii=False) + "\n"


text = build()
if "--check" in sys.argv:
    if not TARGET.exists() or TARGET.read_text("utf8") != text:
        sys.exit("data/history/lives.json is not what scripts/build-lives.py writes")
    print("lives: ok")
else:
    TARGET.write_text(text, "utf8")
    print(len(json.loads(text)["lives"]), "lives")
