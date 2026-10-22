#!/usr/bin/env bash
# Open or update one GitHub issue per problem the availability run recorded (SPEC §6.4):
# a source failing twice in a row, the circuit breaker, a reversal waiting for review, a blocked
# push, or a failed check. Issues are matched by exact title, so a recurring problem updates the
# same issue with a comment instead of opening a new one.
set -uo pipefail

cd "$(git rev-parse --show-toplevel)"
issues=".availability-state/run/issues.json"
run_url="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-}/actions/runs/${GITHUB_RUN_ID:-}"

if [ "${JOB_STATUS:-success}" != "success" ]; then
  mkdir -p .availability-state/run
  python3 - "$run_url" <<'PY'
import json, sys
from pathlib import Path
path = Path(".availability-state/run/issues.json")
issues = json.loads(path.read_text()) if path.is_file() else []
if not issues:
    issues.append({"title": "availability-check-failed",
                   "body": f"The availability run failed before it recorded a reason (a test, the --check invariants, or the job itself). Nothing was committed. {sys.argv[1]}"})
    path.write_text(json.dumps(issues, indent=2) + "\n")
PY
fi

if [ ! -s "$issues" ]; then
  echo "availability: no issues to report"
  exit 0
fi
if ! command -v gh >/dev/null 2>&1; then
  echo "availability: gh is not installed; issues recorded in $issues"
  exit 0
fi

python3 - "$issues" <<'PY' | while IFS=$'\t' read -r title body_file; do
import json, sys, tempfile
for issue in json.loads(open(sys.argv[1]).read()):
    handle = tempfile.NamedTemporaryFile("w", delete=False, suffix=".md")
    handle.write(issue["body"])
    handle.close()
    print(f"{issue['title']}\t{handle.name}")
PY
  printf '\n\n%s\n' "Run: ${run_url}" >> "$body_file"
  number="$(gh issue list --state open --search "\"${title}\" in:title" --json number,title \
    --jq ".[] | select(.title == \"${title}\") | .number" | head -1)"
  if [ -n "$number" ]; then
    gh issue comment "$number" --body-file "$body_file" && echo "availability: updated #${number} ${title}"
  else
    gh issue create --title "$title" --body-file "$body_file" && echo "availability: opened ${title}"
  fi
  rm -f "$body_file"
done
exit 0
