#!/bin/bash
# withab.sh <command...>: serve the three builds with abserve.mjs on 5000
# (API -> the pinlazy-r1 copy's backend on 5001) while <command> runs.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
cd $S/pl-r1/h
nice -n -15 node abserve.mjs 5000 5001 head=$S/pl-r1-head/dist-ab before=$S/pl-r1-before/dist-ab unit=${UNIT_DIST:-$S/pl-r1-after1/dist-ab} > /dev/null 2>&1 &
AB=$!
for i in $(seq 1 30); do curl -s -o /dev/null --max-time 2 -H "Host: head.localhost:5000" http://127.0.0.1:5000/ && break; sleep 1; done
echo "start $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)"
"$@"
echo "end $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)"
kill $AB
