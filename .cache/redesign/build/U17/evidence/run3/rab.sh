#!/bin/bash
# rab.sh <N> <out.jsonl> <dist-a> <ready-a> <dist-b> <ready-b> ... : interleaved route-served runs of
# /dashboard?view=launches (SPEC §6.5 recipe, served from each copy's production build through page.route,
# so no port is used), each run in a fresh browser; prints medians and maxima per side.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
N=$1; OUT=$2; shift 2
: > "$OUT"
args=("$@")
for i in $(seq 1 "$N"); do
  for ((k=0; k<${#args[@]}; k+=2)); do
    dist=${args[k]}; ready=${args[k+1]}
    line=$(nice -n -15 timeout 120 node $S/u17/run3/rmeasure.mjs "$dist" "/dashboard?view=launches" launches "$ready" "Export ledger (CSV)" 1)
    echo "{\"side\":\"$(basename $(dirname $dist))\",\"run\":$i,\"load\":\"$(cut -d' ' -f1 /proc/loadavg)\",\"m\":${line:-null}}" >> "$OUT"
  done
done
python3 - "$OUT" <<'PY'
import json, sys, statistics as st
rows = [json.loads(l) for l in open(sys.argv[1])]
keys = ["h1", "content", "first", "act", "stage", "longest", "longestAfterMount", "tbt", "cls", "TaskDuration", "LayoutCount", "RecalcStyleCount"]
sides = []
for r in rows:
    if r["side"] not in sides: sides.append(r["side"])
for side in sides:
    ms = [r["m"] for r in rows if r["side"] == side and r["m"]]
    out = []
    for k in keys:
        vals = [m[k] for m in ms if m.get(k) is not None]
        if vals: out.append(f"{k} {round(st.median(vals),3)}/{round(max(vals),3)}")
    print(f"{side:10s} n={len(ms)} " + " | ".join(out))
    if ms and ms[0].get("stage") is not None:
        d = [m["stage"] - m["content"] for m in ms if m.get("stage") is not None]
        print(f"{'':10s} stage-content median {st.median(d)} max {max(d)}")
print("loads", " ".join(r["load"] for r in rows))
PY
