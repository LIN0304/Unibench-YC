#!/bin/bash
# Turn the clean copy into HEAD (its servers keep running; Vite picks up the files).
set -euo pipefail
W=${1:?worktree}
git -C "$W" checkout -- src/App.tsx src/lib/motion.ts src/main.tsx scripts/check-budgets.mjs docs/COSMIC.md \
  src/components/launches/ModelReleasesView.tsx src/components/lineage/BenchmarkGraphView.tsx \
  tests/e2e/cosmic-foundation.spec.ts tests/e2e/shell-navigation.spec.ts tests/e2e/reveal-revisit.spec.ts
for f in src/components/LazyView.tsx src/components/lazy-view.css tests/lazy-view.test.ts tests/e2e/reveal-late.spec.ts tests/e2e/reveal-lazy-isolation.spec.ts; do rm -f "${W:?}/$f"; done
git -C "$W" status --short | grep -v '^??' || true
echo "HEAD mode: $W"
