#!/bin/bash
# abtest.sh <log> <runs> <spec[:line]> [grep]: the SPEC §6.3 A/B on the dev server: the same spec on
# HEAD (+ PIN-LAZY + stubs) and on the unit's copy, alternately, 1 worker, nice -n -15.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
L=$S/u17/run3/$1; runs=$2; spec=$3; g=${4:-}
: > "$L"
for i in $(seq 1 "$runs"); do
  for side in head unit; do
    $S/u17/run3/swap.sh $side >> "$L" 2>&1
    W=$S/wt-u17; [ "$side" = head ] && W=$S/u17-head
    cd "$W"
    echo "## $side run $i load=$(cut -d' ' -f1-3 /proc/loadavg)" >> "$L"
    if [ -n "$g" ]; then
      ATLAS_TEST_BASE_URL=http://127.0.0.1:5200 nice -n -15 npx playwright test -c .cache/pw.config.ts --workers=1 "$spec" -g "$g" 2>&1 | grep -E "✓|✘|passed|failed|Error:|Timeout" | head -8 >> "$L"
    else
      ATLAS_TEST_BASE_URL=http://127.0.0.1:5200 nice -n -15 npx playwright test -c .cache/pw.config.ts --workers=1 "$spec" 2>&1 | grep -E "✓|✘|passed|failed|Error:|Timeout" | head -8 >> "$L"
    fi
    git -C "$W" checkout -- artifacts 2>/dev/null
  done
done
$S/u17/run3/swap.sh unit >> "$L" 2>&1
grep -E "^## |✓|✘" "$L"
