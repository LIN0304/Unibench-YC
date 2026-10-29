# Summarises diag.mjs output: per build, medians of FCP, first DOM time of
# the view root, and the time the root's first paint could happen.
import sys, json, statistics, re
rows = {"head": [], "unit": []}
for line in open(sys.argv[1]):
    m = re.match(r"(head|unit) wall (\d+) (\{.*\})$", line.strip())
    if not m: continue
    d = json.loads(m.group(3))
    fcp = next((int(p.split("=")[1]) for p in d["paint"] if p.startswith("first-contentful-paint")), None)
    rows[m.group(1)].append({"wall": int(m.group(2)), "fcp": fcp, "root": d["seen"].get("root"), "h1": d["seen"].get("h1"),
        "longest": max([t[1] for t in d["tasks"]] or [0])})
for b, rs in rows.items():
    med = lambda k: statistics.median([r[k] for r in rs if r[k] is not None])
    print(b, len(rs), "runs; median fcp", med("fcp"), "root-in-DOM", med("root"), "h1-in-DOM", med("h1"), "wall", med("wall"), "longest", med("longest"))
    print("   fcp", sorted(r["fcp"] for r in rs if r["fcp"]), "root", sorted(r["root"] for r in rs if r["root"]))
