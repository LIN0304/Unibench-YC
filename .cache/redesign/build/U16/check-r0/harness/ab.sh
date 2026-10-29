#!/bin/bash
# Interleaved A/B (SPEC §6.4): HEAD build on 5104, unit build on 5102 (vite
# preview of each copy's dist-ab), N runs each, HEAD first, under nice -n -15
# when allowed. Appends one JSON line per run to <out>.jsonl.
#   ab.sh <runs> <mode: deep|rail> <out> [cpuRate]
H=/home/user/Unibench-YC/.cache/redesign/build/U16/check-r0/harness
N=${1:?runs}; MODE=${2:?mode}; OUT=${3:?out}; RATE=${4:-1}
NICE="nice -n -15"; $NICE true 2>/dev/null || NICE=""
for i in $(seq 1 "$N"); do
  for b in head unit; do
    port=5104; [ "$b" = unit ] && port=5102
    line=$($NICE node "$H/measure.mjs" "http://127.0.0.1:$port" "$MODE" "$RATE" 2>>"$OUT.err")
    echo "{\"build\":\"$b\",\"run\":$i,\"r\":$line}" >> "$OUT.jsonl"
  done
done
