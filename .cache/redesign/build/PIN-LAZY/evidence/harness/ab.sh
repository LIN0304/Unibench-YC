#!/bin/bash
# Interleaved A/B of the given specs on one clean copy: unit, HEAD, unit, HEAD, ...
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
W=$S/pinlazy; N=${N:-3}; OUT=${OUT:?out}
for i in $(seq 1 $N); do
  for mode in unit head; do
    if [ $mode = unit ]; then $S/pinlazy-build-scripts/sync.sh $W --pins >/dev/null; else $S/pinlazy-build-scripts/to-head.sh $W >/dev/null; fi
    sleep 3
    echo "== run $i $mode $(uptime | sed 's/.*load/load/')" >> $OUT
    (cd $W && ATLAS_TEST_BASE_URL=http://127.0.0.1:5000 nice -n -15 npx playwright test -c .cache/pw.config.ts --workers=1 "$@" 2>&1 | grep -E "^\s+(✓|✘)|passed|failed|flaky") >> $OUT
  done
done
$S/pinlazy-build-scripts/sync.sh $W --pins >/dev/null
echo "== done (copy back in unit mode)" >> $OUT
