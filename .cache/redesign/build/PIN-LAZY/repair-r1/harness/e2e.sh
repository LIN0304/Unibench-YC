#!/bin/bash
# e2e.sh <tag> <workers> <spec...>: run specs on the pinlazy-r1 copy's dev
# server (5000), logging start/end time and load. Restores artifacts/.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
W=$S/pinlazy-r1; TAG=${1:?tag}; WORKERS=${2:?workers}; shift 2
LOG=$S/pl-r1/e2e-$TAG.log
cd $W
echo "== $TAG start $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)" > $LOG
ATLAS_TEST_BASE_URL=http://127.0.0.1:5000 npx playwright test -c .cache/pw.config.ts --workers=$WORKERS "$@" >> $LOG 2>&1
RC=$?
echo "== $TAG exit $RC end $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)" >> $LOG
git -C $W checkout -- artifacts 2>/dev/null
tail -12 $LOG
