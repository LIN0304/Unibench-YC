"""U16 checker: recompute every count the Benchmark graph prints, from the committed data only."""
import json, collections, sys
R = "/home/user/Unibench-YC/"
fam = json.load(open(R + "data/benchmarks/families.json"))
atlas = json.load(open(R + "data/raw/atlas.json"))
out = {}
# --- records and families (curator lists, then overrides) ---
home = {}
def listed(f):
    ids = list(f.get("members") or [])
    if f.get("hubRecord"): ids.append(f["hubRecord"])
    for v in f.get("versions") or []: ids += v.get("records") or []
    for t in f.get("tracks") or []: ids += t.get("records") or []
    for i in f.get("implementations") or []: ids += i.get("records") or []
    return ids
for f in fam["families"]:
    for rid in listed(f):
        home.setdefault(rid, f["id"])
for rid, ov in (fam.get("records") or {}).items():
    home[rid] = ov["family"]
catalog_ids = [b["id"] for b in atlas["benchmarks"]]
out["catalog_records"] = len(catalog_ids)
out["records_homed"] = len(home)
out["records_homed_in_catalog"] = sum(1 for r in home if r in set(catalog_ids))
out["catalog_not_homed"] = [r for r in catalog_ids if r not in home]
count = collections.Counter(home.values())
fams = [f for f in fam["families"] if count.get(f["id"], 0) > 0 or f.get("kind") == "history-only"]
out["families"] = len(fams)
# --- drawn versions ---
def drawable(v):
    if not v.get("sourcedOnly"): return True
    e = v.get("existence") or {}
    return e.get("check") == "confirmed" and bool(e.get("sourceUrl"))
drawn = {f["id"]: [v for v in (f.get("versions") or []) if drawable(v)] for f in fams}
multi = [f for f in fams if len(drawn[f["id"]]) >= 2]
out["drawn_versions"] = sum(len(v) for v in drawn.values())
out["version_families"] = len(multi)
out["chain_versions"] = sum(len(drawn[f["id"]]) for f in multi)
out["multi_ids"] = [f["id"] for f in multi]
out["undated_drawn_versions"] = sum(1 for vs in drawn.values() for v in vs if not (v.get("released") or {}).get("date"))
out["undated_chain_versions"] = sum(1 for f in multi for v in drawn[f["id"]] if not (v.get("released") or {}).get("date"))
unplaced = [(f["id"], u["label"], u.get("existence")) for f in fams for u in (f.get("unplacedVersions") or [])]
out["unplaced_versions"] = len(unplaced)
out["unplaced_families"] = len({u[0] for u in unplaced})
# --- dated entries ---
entries = []
for f in fams:
    dom = f.get("domain") or "unresolved"
    def add(kind, part, r, eid):
        if r and r.get("date"): entries.append(dict(kind=kind, fam=f["id"], label=f["label"], part=part, r=r, id=eid, dom=dom))
    add("family", f["label"], f.get("released"), f["id"])
    for v in drawn[f["id"]]: add("version", v["label"], v.get("released"), f["id"] + "@" + v["id"])
    for t in f.get("tracks") or []: add("track", t["label"], t.get("released"), f["id"] + ":track:" + t["id"])
    for n, i in enumerate(f.get("implementations") or []):
        add("family-port" if f.get("kind") == "implementation-only" else "port", i["label"], i.get("released"), f"{f['id']}:port:{n}")
out["dated_entries"] = len(entries)
st = collections.Counter(e["r"].get("dateStatus") for e in entries)
out["status"] = dict(st)
out["check"] = dict(collections.Counter(e["r"].get("check") for e in entries))
out["precision"] = dict(collections.Counter(e["r"].get("precision") for e in entries))
out["by_kind"] = dict(collections.Counter(e["kind"] for e in entries))
dates = sorted(e["r"]["date"] for e in entries)
out["first_last"] = [dates[0], dates[-1]]
dated_f = {e["fam"] for e in entries}
out["families_dated"] = len(dated_f)
out["families_with_confirmed_entry"] = len({e["fam"] for e in entries if e["r"].get("dateStatus") == "confirmed"})
out["families_undated"] = len(fams) - len(dated_f)
out["dateBasis_verifier_found_single"] = sum(1 for e in entries if e["r"].get("dateBasis") == "verifier-found" and e["r"].get("dateStatus") == "single-source")
# candidates
def cands(r):
    if r.get("candidates"): return [c["date"] for c in r["candidates"]]
    return [r["date"]] if r.get("date") else []
def years(r): return sorted({d[:4] for d in cands(r)})
# first dated per family
SR = {"confirmed": 0, "single-source": 1, "disputed": 2}
KR = {"family": 0, "family-port": 1, "version": 2, "track": 3, "port": 4}
first = {}
for e in entries:
    h = first.get(e["fam"])
    if not h: first[e["fam"]] = e; continue
    a, b = min(cands(e["r"])), min(cands(h["r"]))
    key_e = (a, SR.get(e["r"].get("dateStatus"), 3), KR[e["kind"]], e["id"])
    key_h = (b, SR.get(h["r"].get("dateStatus"), 3), KR[h["kind"]], h["id"])
    if key_e < key_h: first[e["fam"]] = e
per_year = collections.Counter(); per_year_conf = collections.Counter(); disagree = []
for e in first.values():
    ys = years(e["r"])
    if len(ys) != 1: disagree.append((e["label"], cands(e["r"]))); continue
    per_year[ys[0]] += 1
    if e["r"].get("dateStatus") == "confirmed": per_year_conf[ys[0]] += 1
out["first_year"] = dict(sorted(per_year.items()))
out["first_year_confirmed"] = dict(sorted(per_year_conf.items()))
out["first_year_disagree"] = sorted(disagree)
out["first_year_confirmed_total"] = sum(per_year_conf.values())
# by kind per year (disputed-year rule)
tab = collections.defaultdict(collections.Counter)
for e in entries:
    ys = years(e["r"])
    tab[e["kind"]][ys[0] if len(ys) == 1 else "disagree"] += 1
out["kind_year"] = {k: dict(sorted(v.items())) for k, v in tab.items()}
# release cells
own = sum(1 for f in fams if (f.get("released") or {}).get("date"))
part = sum(1 for f in fams if not (f.get("released") or {}).get("date") and f["id"] in dated_f)
out["release_cells"] = [own, part, len(fams) - own - part]
# domains
dom = collections.defaultdict(lambda: [0, 0])
for f in fams:
    d = f.get("domain") or "unresolved"
    dom[d][0] += 1; dom[d][1] += count.get(f["id"], 0)
out["domains"] = dict(dom)
out["records_in_families"] = sum(count.get(f["id"], 0) for f in fams)
out["historyImportedAt"] = fam.get("historyImportedAt"); out["builtAt"] = fam.get("builtAt")
out["snapshot_date"] = atlas.get("stats", {}).get("snapshot_date")
# null-source candidates
nulls = []
for e in entries:
    for c in e["r"].get("candidates") or []:
        if not c.get("sourceUrl"): nulls.append((e["label"], e["part"], c["date"]))
out["null_source_candidates"] = nulls
# implementation-only families' port-dated
out["impl_only_families"] = sum(1 for f in fams if f.get("kind") == "implementation-only")
json.dump(out, sys.stdout, indent=1, default=str)
