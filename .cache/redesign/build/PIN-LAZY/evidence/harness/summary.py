# R-17 verdicts from perf.mjs output: medians per scenario and build.
import json, sys, statistics
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
errors = [r for r in rows if "error" in r]
rows = [r for r in rows if "error" not in r]
timing = ["h1", "content", "act", "TaskDuration", "longest"]
counts = ["LayoutCount", "RecalcStyleCount"]
fail = 0
for sc in sorted({r["scenario"] for r in rows}):
    h = [r for r in rows if r["scenario"] == sc and r["build"] == "head"]
    u = [r for r in rows if r["scenario"] == sc and r["build"] == "unit"]
    print(f"== {sc}: runs head {len(h)} unit {len(u)}; load {min(r['load'] for r in h+u):.1f}-{max(r['load'] for r in h+u):.1f}")
    for k in timing + counts + ["cls", "ScriptDuration", "longestAfterMount"]:
        hv = [r[k] for r in h if r.get(k) is not None]; uv = [r[k] for r in u if r.get(k) is not None]
        if not hv or not uv:
            if uv: print(f"   {k:17s} unit median {statistics.median(uv):9.1f} max {max(uv):9.1f}")
            continue
        mh, mu = statistics.median(hv), statistics.median(uv)
        if k in timing: limit = max(mh * 0.05, 30); worse = mu - mh > limit
        elif k in counts: limit = max(mh * 0.10, 10); worse = mu - mh > limit
        elif k == "cls": limit = 0.01; worse = mu > mh + 0.01
        else: limit = None; worse = False
        fail += worse
        print(f"   {k:17s} head {mh:9.2f} unit {mu:9.2f} (max {max(hv):9.1f} / {max(uv):9.1f}){'  SLOWER' if worse else ''}")
print(f"{fail} metric(s) over threshold; {len(errors)} run errors")
for e in errors[:5]: print("   error", e)
