#!/bin/bash
# U16 checker round 0: make the two clean copies.
#   unit: HEAD + PIN-LAZY's main-tree files + P-LAZY-1/2 pinned specs + the launches
#         P-LAZY-4 stub + U16's 22 files + P-U16-1-2 (App.tsx) + P-U16-3 (cosmic-foundation)
#   head: HEAD + PIN-LAZY's main-tree files + P-LAZY-1/2 pinned specs + both P-LAZY-4 stubs
set -euo pipefail
R=/home/user/Unibench-YC
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
B=$R/.cache/redesign/build
PL="src/App.tsx src/lib/motion.ts src/main.tsx src/components/LazyView.tsx src/components/lazy-view.css scripts/check-budgets.mjs vite.config.ts docs/COSMIC.md tests/lazy-view.test.ts tests/e2e/reveal-late.spec.ts tests/e2e/reveal-revisit.spec.ts tests/e2e/reveal-lazy-isolation.spec.ts"
U16=$(python3 -c "import json;print(' '.join(json.load(open('$B/report-U16.json'))['files']))")
which=${1:?unit|head}
if [ "$which" = unit ]; then
  "$R/.cache/orchestrator/clean-copy.sh" chk-u16 5102 5103 $PL $U16
  W=$S/chk-u16
  cp "$B/PIN-LAZY/draft-stubs/src/components/launches/ModelReleasesView.tsx" "$W/src/components/launches/ModelReleasesView.tsx"
  cp "$B/PIN-LAZY/pins/tests/e2e/cosmic-foundation.spec.ts" "$W/tests/e2e/cosmic-foundation.spec.ts"
  cp "$B/PIN-LAZY/pins/tests/e2e/shell-navigation.spec.ts" "$W/tests/e2e/shell-navigation.spec.ts"
  ( cd "$W" && patch -p1 --no-backup-if-mismatch < "$B/U16/P-U16-1-2.App.patch" && patch -p1 --no-backup-if-mismatch < "$B/U16/P-U16-3.cosmic-foundation.patch" )
else
  "$R/.cache/orchestrator/clean-copy.sh" chk-u16-head 5104 5105 $PL
  W=$S/chk-u16-head
  cp "$B/PIN-LAZY/draft-stubs/src/components/launches/ModelReleasesView.tsx" "$W/src/components/launches/ModelReleasesView.tsx"
  cp "$B/PIN-LAZY/draft-stubs/src/components/lineage/BenchmarkGraphView.tsx" "$W/src/components/lineage/BenchmarkGraphView.tsx"
  cp "$B/PIN-LAZY/pins/tests/e2e/cosmic-foundation.spec.ts" "$W/tests/e2e/cosmic-foundation.spec.ts"
  cp "$B/PIN-LAZY/pins/tests/e2e/shell-navigation.spec.ts" "$W/tests/e2e/shell-navigation.spec.ts"
fi
mkdir -p "$W/.cache" && cp "$R/.cache/orchestrator/pw.config.ts" "$W/.cache/pw.config.ts"
( cd "$W" && git status --short | sort > .logs/status.txt; sha256sum $PL $U16 tests/e2e/cosmic-foundation.spec.ts tests/e2e/shell-navigation.spec.ts src/components/launches/ModelReleasesView.tsx src/components/lineage/BenchmarkGraphView.tsx 2>/dev/null | sort -u > .logs/sha256.txt )
echo "made $W"
