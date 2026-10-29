#!/bin/bash
# Perf A/B (SPEC §6.4): HEAD vs PIN-LAZY before the repair vs after, served by
# abserve.mjs on 5000 (API proxied to the pinlazy-r1 copy's backend on 5001),
# measured by perf-r1.mjs under nice -n -15.   run-ab.sh <runs> <tag> <scenarios> [builds]
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
H=$S/pl-r1/h; RUNS=${1:?runs}; TAG=${2:?tag}; ONLY=${3:?scenarios}; BUILDS=${4:-head,before,unit}
cd $H
nice -n -15 node abserve.mjs 5000 5001 head=$S/pl-r1-head/dist-ab before=$S/pl-r1-before/dist-ab unit=${UNIT_DIST:-$S/pl-r1-after1/dist-ab} > abserve-$TAG.log 2>&1 &
AB=$!
for i in $(seq 1 30); do curl -s -o /dev/null --max-time 2 -H "Host: head.localhost:5000" http://127.0.0.1:5000/ && break; sleep 1; done
echo "start $(date -u +%T) $(cut -d' ' -f1-3 /proc/loadavg) builds=$BUILDS" > $S/pl-r1/$TAG.log
BUILDS=$BUILDS nice -n -15 node perf-r1.mjs $RUNS $S/pl-r1/$TAG.jsonl $ONLY >> $S/pl-r1/$TAG.log 2>&1
echo "end $(date -u +%T) $(cut -d' ' -f1-3 /proc/loadavg)" >> $S/pl-r1/$TAG.log
kill $AB
python3 sum-r1.py $S/pl-r1/$TAG.jsonl > $S/pl-r1/$TAG.summary
cat $S/pl-r1/$TAG.summary
