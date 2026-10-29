# R-17 verdicts (SPEC §6.4) from perf-r1.mjs output: medians per scenario and
# build; every build other than "head" is compared with HEAD.
import json, sys, statistics
rows = [json.loads(l) for f in sys.argv[1:] for l in open(f) if l.strip()]
errors = [r for r in rows if "error" in r]
rows = [r for r in rows if "error" not in r]
timing = ["h1", "content", "act", "TaskDuration", "longest"]
counts = ["LayoutCount", "RecalcStyleCount"]
info = ["cls", "cpuMain", "cpuAll", "ScriptDuration", "tbt", "fcp", "dcl", "longestAfterMount"]
builds = sorted({r["build"] for r in rows if r["build"] != "head"})
fail = []
for sc in sorted({r["scenario"] for r in rows}):
    h = [r for r in rows if r["scenario"] == sc and r["build"] == "head"]
    for b in builds:
        u = [r for r in rows if r["scenario"] == sc and r["build"] == b]
        if not u: continue
        loads = [r["load"] for r in h + u]; busy = [r["busy"] for r in h + u if r.get("busy") is not None]
        print(f"== {sc} [{b}]: runs head {len(h)} {b} {len(u)}; load1 {min(loads):.2f}-{max(loads):.2f}; cpu busy {min(busy):.2f}-{max(busy):.2f}")
        for k in timing + counts + info:
            hv = [r[k] for r in h if r.get(k) is not None]; uv = [r[k] for r in u if r.get(k) is not None]
            if not hv or not uv:
                if uv: print(f"   {k:17s} {b} median {statistics.median(uv):9.1f} max {max(uv):9.1f}")
                continue
            mh, mu = statistics.median(hv), statistics.median(uv)
            if k in timing: limit = max(mh * 0.05, 30); worse = mu - mh > limit
            elif k in counts: limit = max(mh * 0.10, 10); worse = mu - mh > limit
            elif k == "cls": limit = 0.01; worse = mu > mh + 0.01
            else: limit = None; worse = False
            if worse: fail.append(f"{sc} [{b}] {k}")
            lim = f" lim {limit:7.2f}" if limit is not None else ""
            print(f"   {k:17s} head {mh:9.2f} {b} {mu:9.2f} d {mu-mh:+8.2f}{lim} (max {max(hv):9.1f} / {max(uv):9.1f}){'  OVER' if worse else ''}")
print(f"{len(fail)} metric(s) over threshold: {fail}; {len(errors)} run errors")
for e in errors[:8]: print("   error", e)
