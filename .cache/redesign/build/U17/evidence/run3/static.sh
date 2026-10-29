#!/bin/bash
# Static checks on the clean copy (HEAD 970660e + PIN-LAZY's build + U17 + pins), one after another, each logged.
W=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/wt-u17
L=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/u17/run3/static
mkdir -p "$L"
cd "$W" || exit 1
run() { local name=$1; shift; local t0=$(date +%s); "$@" > "$L/$name.log" 2>&1; local rc=$?; echo "$name rc=$rc $(( $(date +%s) - t0 ))s load=$(cut -d' ' -f1-3 /proc/loadavg)" >> "$L/static.summary"; }
: > "$L/static.summary"
echo "start $(date -u +%FT%TZ)" >> "$L/static.summary"
run tsc npx tsc -b
run vitest npx vitest run
run python npm run test:python
run checkdata npm run check:data
run vitebuild npx vite build
run budgets node scripts/check-budgets.mjs
run prettier npx prettier --check src/components/launches tests/launches.test.ts tests/e2e/model-releases.spec.ts data/releases/survey-gaps.json src/cosmic/pages/launches.css
git -C "$W" checkout -- artifacts 2>/dev/null
echo "done $(date -u +%FT%TZ)" >> "$L/static.summary"
