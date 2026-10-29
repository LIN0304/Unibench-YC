"""Medians, maxima and verdicts for U17's interleaved runs (SPEC R-17, R-18, A-U17-13).

python3 verdict.py <runs.jsonl>   (lines: {"side": "head"|"unit", "mode": ..., "run": n, "load": "..", "m": {...}})
"""
import json
import statistics as st
import sys

rows = [json.loads(line) for line in open(sys.argv[1]) if line.strip()]
modes = []
for r in rows:
    if r["mode"] not in modes:
        modes.append(r["mode"])


def med(ms, key):
    vals = [m[key] for m in ms if m.get(key) is not None]
    return (st.median(vals), max(vals), len(vals)) if vals else None


verdicts = []
for mode in modes:
    by = {side: [r["m"] for r in rows if r["mode"] == mode and r["side"] == side and r["m"]] for side in ("head", "unit")}
    print(f"== {mode}: head {len(by['head'])} runs, unit {len(by['unit'])} runs")
    for key in ["h1", "content", "first", "act", "stage", "longest", "longestAfterMount", "tbt", "cls", "TaskDuration", "LayoutCount", "RecalcStyleCount"]:
        h, u = med(by["head"], key), med(by["unit"], key)
        if not h and not u:
            continue
        fmt = lambda x: "-" if not x else f"{round(x[0], 3)} (max {round(x[1], 3)})"
        print(f"  {key:18s} head {fmt(h):26s} unit {fmt(u)}")
    um = by["unit"]
    hm = by["head"]
    if not um:
        continue
    # R-17 timing thresholds against HEAD (h1 and content: the page and the view's arrival).
    for key in (["h1", "content", "first"] if mode == "dash" else ["h1", "content"]):
        h, u = med(hm, key), med(um, key)
        if h and u:
            limit = h[0] + max(0.05 * h[0], 30)
            verdicts.append((f"{mode} {key} median {u[0]} <= HEAD {h[0]} + max(5%, 30 ms) = {round(limit, 1)}", u[0] <= limit))
    h, u = med(hm, "cls"), med(um, "cls")
    if h and u:
        verdicts.append((f"{mode} CLS median {round(u[0], 4)} <= HEAD {round(h[0], 4)} + 0.01", u[0] <= h[0] + 0.01))
    if mode == "dash":
        continue
    # A-U17-13: first h2 and an enabled export within the HEAD stub + 100 ms.
    for key, words in [("first", "nav -> h2"), ("act", "nav -> enabled export")]:
        h, u = med(hm, key), med(um, key)
        if h and u:
            verdicts.append((f"{mode} {words}: median {u[0]} <= HEAD stub {h[0]} + 100", u[0] <= h[0] + 100))
    # data-stage="complete" at most 2 s after data-view-ready (per run).
    gaps = [m["stage"] - m["content"] for m in um if m.get("stage") is not None]
    if gaps:
        verdicts.append((f"{mode} stage - content: median {st.median(gaps)}, max {max(gaps)} <= 2000 (every run)", max(gaps) <= 2000))
    missing = [m for m in um if m.get("stage") is None]
    if missing:
        verdicts.append((f"{mode} {len(missing)} run(s) never reached data-stage=complete within 15 s", False))
    # R-18: long tasks after the mount mark.
    lam = [m["longestAfterMount"] for m in um if m.get("longestAfterMount") is not None]
    if lam:
        verdicts.append((f"{mode} R-18 longest task after mount: median {st.median(lam)} < 200", st.median(lam) < 200))
        verdicts.append((f"{mode} R-18 longest task after mount: max {max(lam)} <= 250", max(lam) <= 250))
    inter = {}
    for m in um:
        for name, v in (m.get("interactions") or {}).items():
            inter.setdefault(name, []).append(v)
    for name, vs in inter.items():
        longest = [v["longest"] for v in vs]
        settled = [v["settled"] for v in vs if v["settled"] is not None]
        verdicts.append((f"{mode} interaction {name}: longest task median {st.median(longest)} (max {max(longest)}) < 200; settled median {st.median(settled) if settled else '-'} ms", st.median(longest) < 200))
print("loads:", " ".join(r["load"] for r in rows))
print()
for words, ok in verdicts:
    print(("PASS  " if ok else "OVER  ") + words)
