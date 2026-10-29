#!/bin/bash
# Performance A/B (SPEC §6.4): HEAD's build vs the unit's, served by
# abserve.mjs on 5000 (API proxied to the copy's backend on 5001),
# measured by perf.mjs under nice -n -15.   run.sh <runs> <tag> [scenarios]
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
P=$S/pinlazy-perf2; RUNS=${1:?runs}; TAG=${2:?tag}; ONLY=${3:-}
cd $P
nice -n -15 node abserve.mjs 5000 5001 head=$S/pinlazy-perf2/builds/head unit=$S/pinlazy-perf2/builds/unit > abserve-$TAG.log 2>&1 &
AB=$!
for i in $(seq 1 30); do curl -s -o /dev/null --max-time 2 -H "Host: head.localhost:5000" http://127.0.0.1:5000/ && break; sleep 1; done
echo "start $(date -u +%T) $(cut -d' ' -f1-3 /proc/loadavg)" > $TAG.log
nice -n -15 node perf.mjs 5000 $RUNS $TAG.jsonl $ONLY >> $TAG.log 2>&1
echo "end $(date -u +%T) $(cut -d' ' -f1-3 /proc/loadavg)" >> $TAG.log
kill $AB
python3 summary.py $TAG.jsonl > $TAG.summary
cat $TAG.summary
