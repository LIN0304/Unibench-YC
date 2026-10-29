"""R-17 / R-18 / A-U16-11 summary of ab.sh output: medians HEAD vs unit."""
import json, statistics, sys
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
by = {"head": [], "unit": []}
for r in rows:
    if r.get("r"): by[r["build"]].append(r["r"])
def med(b, k):
    v = [x[k] for x in by[b] if x.get(k) is not None]
    return statistics.median(v) if v else None
timings = ["h1", "content", "first", "act", "TaskDuration", "longest"]
counts = ["LayoutCount", "RecalcStyleCount"]
print(f"runs head={len(by['head'])} unit={len(by['unit'])}; load {min(float(x['load'][0]) for x in by['head']+by['unit'])}-{max(float(x['load'][1]) for x in by['head']+by['unit'])}")
over = []
for k in timings + counts + ["cls", "ScriptDuration", "tbt", "rows363", "graph", "stage", "longestAfterMount"]:
    h, u = med("head", k), med("unit", k)
    if h is None and u is None: continue
    line = f"{k:18} head {h} unit {u}"
    if h is not None and u is not None:
        d = u - h
        if k in timings:
            lim = max(0.05 * h, 30); line += f"  d {d:+.1f} (limit {lim:.1f})"
            if d > lim: over.append(k); line += "  OVER"
        elif k in counts:
            lim = max(0.10 * h, 10); line += f"  d {d:+.1f} (limit {lim:.1f})"
            if d > lim: over.append(k); line += "  OVER"
        elif k == "cls":
            line += f"  d {d:+.4f} (limit 0.01)"
            if d > 0.01: over.append(k); line += "  OVER"
    print(line)
u = by["unit"]
lam = [x["longestAfterMount"] for x in u if x.get("longestAfterMount") is not None]
if lam:
    print(f"R-18 unit longestAfterMount median {statistics.median(lam)} max {max(lam)} (all {sorted(lam)})")
stage_minus = [x["stage"] - x["content"] for x in u if x.get("stage") is not None]
if stage_minus: print(f"A-U16-11 stage - content median {statistics.median(stage_minus)} max {max(stage_minus)}")
hf, uf = med("head", "first"), med("unit", "first")
ha, ua = med("head", "act"), med("unit", "act")
if hf is not None and uf is not None: print(f"A-U16-11 h2: unit {uf} vs stub {hf} + 100 = {hf+100}: {'pass' if uf <= hf + 100 else 'FAIL'}")
if ha is not None and ua is not None: print(f"A-U16-11 export: unit {ua} vs stub {ha} + 100 = {ha+100}: {'pass' if ua <= ha + 100 else 'FAIL'}")
print("over R-17:", over or "none")
