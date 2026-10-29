#!/bin/bash
# Run Playwright specs on the clean copy wt-u17 (dev servers 5200/5201): pw.sh <log-name> <workers> <specs...>
W=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/wt-u17
L=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/u17/run3
name=$1; workers=$2; shift 2
cd "$W" || exit 1
echo "start $(date -u +%T) load=$(cut -d' ' -f1-3 /proc/loadavg) workers=$workers $*" > "$L/$name.log"
ATLAS_TEST_BASE_URL=http://127.0.0.1:5200 nice -n -15 npx playwright test -c .cache/pw.config.ts --workers="$workers" "$@" >> "$L/$name.log" 2>&1
rc=$?
echo "end $(date -u +%T) rc=$rc load=$(cut -d' ' -f1-3 /proc/loadavg)" >> "$L/$name.log"
git -C "$W" checkout -- artifacts 2>/dev/null
exit $rc
