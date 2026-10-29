#!/bin/bash
# Static checks on a clean copy: tsc, vitest, python, check:data, build, budgets.
W=${1:?copy}; OUT=${2:?outdir}; mkdir -p "$OUT"; cd "$W" || exit 1
run() { local name=$1; shift; local t0=$(date +%s); echo "== $name start $(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg)" >> "$OUT/static.log"; nice -n -15 "$@" > "$OUT/$name.log" 2>&1; local rc=$?; echo "== $name exit $rc in $(( $(date +%s) - t0 ))s load $(cut -d' ' -f1-3 /proc/loadavg)" >> "$OUT/static.log"; }
run tsc npx tsc -b
run vitest npx vitest run
run python npm run test:python
run checkdata npm run check:data
run build npm run build
run budgets node scripts/check-budgets.mjs
run budgets-measure node scripts/check-budgets.mjs --measure
git -C "$W" checkout -- artifacts 2>/dev/null
git -C "$W" status --short | grep -v '^??' > "$OUT/status-after.txt"
echo "== done $(date -u +%T)" >> "$OUT/static.log"
