# CI files waiting to be installed

`api-availability.yml` is the scheduled API availability monitor (docs/COSMIC.md and SPEC §6):
every 6 hours it reads each provider's API docs, and it commits the confirmed changes to
`data/availability/`. A model that stops being served is marked Unavailable, never deleted.

It lives here, not in `.github/workflows/`, because the tool that pushed this branch may not
create workflow files. To switch the monitor on, copy the file unchanged:

```sh
mkdir -p .github/workflows
cp ci/api-availability.yml .github/workflows/api-availability.yml
git add .github/workflows/api-availability.yml
git commit -m "Install the API availability monitor"
```

GitHub runs scheduled workflows only from the default branch, so the monitor starts once this
file is on the default branch. `tests/test_availability_workflow.py` checks the installed copy
and fails if it drifts from this one. If the default branch is protected, allow
`github-actions[bot]` to push `data/availability/**`, or the run opens an
`availability-push-blocked` issue.
