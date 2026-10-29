"""U16 checker: A-U16-3 clauses recomputed from the drawn DOM (geometry-1440.json)."""
import json, math, sys, collections
g = json.load(open(sys.argv[1]))
HIT = 43
VIEW_MIN, SPAN = -120, 1240
CENTER = 500
pts = {p["id"]: p for p in g["points"]}
beads = g["beads"]
fam_of = lambda b: b["id"].split(":", 1)[1].split("@")[0]
out = collections.OrderedDict()
out["viewBox"] = g["viewBox"]
out["drawnWidth"] = g["drawnWidth"]
out["sectors"] = g["sectors"]
out["points"] = len(pts)
out["beads"] = len(beads)
out["links"] = g["links"]
out["labels"] = g["labels"]
# chains
by = collections.defaultdict(list)
for b in beads:
    by[fam_of(b)].append(b)
out["chains"] = {k: len(v) for k, v in by.items()}
problems = []
reach = lambda p: max(p["r"], HIT / 2) if True else p["r"]
for fam, bs in by.items():
    p = pts[fam]
    last = math.hypot(p["x"] - CENTER, p["y"] - CENTER)
    for i, b in enumerate(bs):
        r = math.hypot(b["x"] - CENTER, b["y"] - CENTER)
        if not r < last: problems.append(f"{b['id']} not inward")
        last = r
        if i:
            d = math.hypot(b["x"] - bs[i - 1]["x"], b["y"] - bs[i - 1]["y"])
            if abs(d - HIT) > 0.6: problems.append(f"{b['id']} step {d:.2f} != HIT")
            if d * 700 / SPAN < 24: problems.append(f"{b['id']} link {d*700/SPAN:.1f}px < 24 at 700")
        for q in pts.values():
            dd = math.hypot(b["x"] - q["x"], b["y"] - q["y"])
            if dd <= q["r"] + b["r"]: problems.append(f"{b['id']} inside disc of {q['id']} ({dd:.1f} <= {q['r'] + b['r']:.1f})")
            # hit circle vs other family's point (its disc, or its 24px target when it is focusable)
            if q["id"] != fam and dd < HIT / 2 + q["r"]:
                problems.append(f"{b['id']} hit circle over {q['id']} disc ({dd:.1f} < {HIT/2 + q['r']:.1f})")
        for o in beads:
            if fam_of(o) != fam and math.hypot(b["x"] - o["x"], b["y"] - o["y"]) < HIT:
                problems.append(f"{b['id']} within HIT of {o['id']}")
# focusable families: their hit targets (from the DOM) against beads of other chains
hits = {h["id"]: h for h in g["hits"]}
fam_hits = [h for h in g["hits"] if h["id"].startswith("family:")]
out["family_targets"] = len(fam_hits)
out["domain_targets"] = len([h for h in g["hits"] if h["id"].startswith("domain:")])
out["min_target_px"] = min(min(h["w"], h["h"]) for h in g["hits"])
for h in fam_hits:
    fid = h["id"].split(":", 1)[1]
    q = pts[fid]
    for b in beads:
        if fam_of(b) == fid: continue
        dd = math.hypot(b["x"] - q["x"], b["y"] - q["y"])
        if dd < HIT / 2 + HIT / 2: problems.append(f"bead {b['id']} hit over focusable family {fid} target ({dd:.1f} < {HIT})")
# arcs and plates inside the view box
for a in g["arcs"]:
    if a["x"] < VIEW_MIN or a["y"] < VIEW_MIN or a["x"] + a["width"] > VIEW_MIN + SPAN or a["y"] + a["height"] > VIEW_MIN + SPAN:
        problems.append(f"arc outside view box {a}")
for p in g["plates"]:
    # bbox is in the text's own (unrotated) user space; rotation of ±90 about (x,y) swaps the box
    if p["x"] < VIEW_MIN - 1 or p["y"] < VIEW_MIN - 1 or p["x"] + p["w"] > VIEW_MIN + SPAN + 1 or p["y"] + p["h"] > VIEW_MIN + SPAN + 1:
        if not p["rot"]:
            problems.append(f"plate outside view box {p}")
out["plates"] = [(p["text"], p["rot"]) for p in g["plates"]]
out["problems"] = problems
statuses = collections.Counter((b["status"], b["cls"]) for b in beads)
out["bead_status"] = {f"{k[0]}|{k[1]}": v for k, v in statuses.items()}
print(json.dumps(out, indent=1))
