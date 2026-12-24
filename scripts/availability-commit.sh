#!/usr/bin/env bash
# Commit what the availability run confirmed (SPEC §6.4), straight to the default branch.
#
# - Nothing changed under data/availability: exit 0.
# - Only checks.json changed (a quiet run): commit it at most once per UTC day, as the heartbeat
#   the site's "Checked <date>" line reads.
# - Anything else is a confirmed transition (or its evidence): commit with one line per change.
# The push is retried after a rebase; if the branch refuses it, the run opens the
# availability-push-blocked issue and fails. The data is never pushed anywhere else.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
changed="$(git status --porcelain -- data/availability)"
if [ -z "$changed" ]; then
  echo "availability: nothing to commit"
  exit 0
fi

run_id="${GITHUB_RUN_ID:-local}"
only_checks="$(printf '%s\n' "$changed" | awk '{print $NF}' | grep -v '^data/availability/checks.json$' || true)"
if [ -z "$only_checks" ]; then
  today="$(date -u +%Y-%m-%d)"
  # The committed checks.json says when it was written; this works with a depth-1 checkout.
  last="$(git show HEAD:data/availability/checks.json 2>/dev/null | python3 -c 'import json,sys; print((json.load(sys.stdin).get("runAt") or "")[:10])' 2>/dev/null || true)"
  if [ "$last" = "$today" ]; then
    echo "availability: heartbeat already committed today ($last); keeping this run's checks.json out of git"
    git checkout -- data/availability/checks.json
    exit 0
  fi
  subject="data(availability): heartbeat [run ${run_id}]"
  body="Sources checked; no confirmed transitions."
else
  transitions=".availability-state/run/transitions.txt"
  count=0
  if [ -s "$transitions" ]; then count="$(grep -c . "$transitions")"; fi
  subject="data(availability): ${count} transitions [run ${run_id}]"
  body="$(cat "$transitions" 2>/dev/null || true)"
fi

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -- data/availability
git commit --quiet -m "$subject" -m "$body"

branch="${GITHUB_REF_NAME:-$(git rev-parse --abbrev-ref HEAD)}"
for attempt in 1 2 3; do
  if git pull --rebase --quiet origin "$branch" && git push --quiet origin "HEAD:${branch}"; then
    echo "availability: pushed ${subject}"
    exit 0
  fi
  echo "availability: push attempt ${attempt} failed"
  sleep $((attempt * 5))
done

mkdir -p .availability-state/run
python3 - "$branch" "$run_id" <<'PY'
import json, sys
from pathlib import Path
path = Path(".availability-state/run/issues.json")
issues = json.loads(path.read_text()) if path.is_file() else []
issues.append({"title": "availability-push-blocked",
               "body": f"Run {sys.argv[2]} could not push its availability commit to {sys.argv[1]} after 3 attempts. "
                       "If the branch is protected, allow github-actions[bot] to push data/availability/**."})
path.write_text(json.dumps(issues, indent=2) + "\n")
PY
exit 1
