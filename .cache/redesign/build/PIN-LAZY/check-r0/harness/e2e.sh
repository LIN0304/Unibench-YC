#!/bin/bash
# e2e.sh <copy> <port> <tag> <workers> <specs...>: runs Playwright on a clean copy, logs with load.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad; N=$S/chk-pinlazy-notes
W=$S/${1:?}; PORT=${2:?}; TAG=${3:?}; WK=${4:?}; shift 4
cd "$W" || exit 1
echo "== $TAG start $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)" > "$N/e2e-$TAG.log"
ATLAS_TEST_BASE_URL=http://127.0.0.1:$PORT nice -n -15 npx playwright test -c .cache/pw.config.ts --workers=$WK "$@" >> "$N/e2e-$TAG.log" 2>&1
echo "== $TAG exit $? end $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)" >> "$N/e2e-$TAG.log"
git -C "$W" checkout -- artifacts 2>/dev/null
