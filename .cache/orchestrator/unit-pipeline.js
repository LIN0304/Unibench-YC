export const meta = {
  name: 'unit-pipeline',
  description: 'Build redesign units from SPEC.md: engineer builds, independent checker verifies, up to three repairs, then commit prep (clean copy on HEAD, message, fact-check, truth audit)',
  phases: [
    { title: 'Build', detail: 'one engineer per unit' },
    { title: 'Verify', detail: 'independent adversarial checker' },
    { title: 'Repair', detail: 'up to three repair rounds' },
    { title: 'Commit prep', detail: 'clean copy on HEAD, message, fact-check, truth audit' },
  ],
}

const R = '/home/user/Unibench-YC'
const D = R + '/.cache/redesign'
const O = R + '/.cache/orchestrator'
const B = D + '/build'
const S = '/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad'
const units = args.units // [{ key, title, start?: 'build'|'verify'|'repair'|'prep', port }]
const NOTE = args.note || ''

const COMMON = `
<context>
UniBench (React 19 + Vite 6 + TypeScript + plain CSS; Playwright e2e, vitest, Python unittest) is being redesigned in the owner's cosmic style, unit by unit. Repo ${R}, branch claude/exciting-hawking-5f3ppd. Read ${O}/BRIEF.md (the owner's request, decisions, absolute rules, what was lost and the lessons) and ${D}/SPEC.md (§0-§2, §5, §6 in full, and your unit's section in §3/§4 in full, plus every section it references). Maps of the code and data are in ${D}/maps/*.md.
</context>
${NOTE}
<non_negotiables>
- Edit ONLY the files your unit owns (SPEC) and the new files it lists. If another unit's file needs a change, write ${D}/pin-requests/<unit>.md (file, line, old -> new, reason) and keep your own work correct.
- Truth (absolute): units in words match what is counted; no unchecked or third-party date or status shown as fact; missing never drawn as zero; only counts count; no fake telemetry.
- A slower page than HEAD is a failure: never raise a test timeout or a budget; split a test if needed. Every lazy view must arrive cheaply (SPEC §2).
- Accessibility per SPEC §1. Never weaken tests/e2e/helpers/audit.ts or another unit's spec.
- Privacy: never name the owner's private Taste atlas posts or creators.
- Match the surrounding code: plain-English comments that explain why. No new dependency unless the SPEC names it.
</non_negotiables>
<working_rules>
- The main tree ${R} holds other units' uncommitted work at the same time. Never git checkout/stash/reset/commit there, never run a build into ${R}/dist, never touch files you do not own.
- Judge your work on a clean copy: ${O}/clean-copy.sh <name> <vite-port> <backend-port> <your files...> makes a worktree under the scratchpad at HEAD plus your files with its own servers; copy ${O}/pw.config.ts to <copy>/.cache/pw.config.ts and run Playwright with -c .cache/pw.config.ts and ATLAS_TEST_BASE_URL. Stop it with ${O}/clean-copy.sh --stop <name>. Use only the ports given to you.
- A/B any persistent failure against a HEAD-only copy (clean-copy.sh <name>-head <port> <port> with no files) before calling it pre-existing. Re-run a timed-out test alone before concluding. Use nice -n -15 for timing-sensitive runs if allowed.
- Kill only processes whose /proc/<pid>/cwd is inside your own copy; never pkill/pgrep -f. Never rm without "\${VAR:?}" guards. Restore ${R}/artifacts with git -C ${R} checkout -- artifacts if a run touched it.
- Keep notes in ${B}/<unit>/NOTES.md (what you built, decisions, measurements, checks with exact commands and counts) and your report in ${B}/report-<unit>.json.
</working_rules>`

const REPORT = { type: 'object', properties: {
  unit: { type: 'string' }, files: { type: 'array', items: { type: 'string' } },
  acceptance: { type: 'array', items: { type: 'string' } }, checks: { type: 'array', items: { type: 'string' } },
  pin_requests: { type: 'array', items: { type: 'string' } }, open_risks: { type: 'array', items: { type: 'string' } },
  summary: { type: 'string' } }, required: ['unit', 'files', 'summary'] }

const VERDICT = { type: 'object', properties: {
  unit: { type: 'string' }, clean: { type: 'boolean' },
  failures: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, file: { type: 'string' }, problem: { type: 'string' }, evidence: { type: 'string' } }, required: ['criterion', 'problem'] } },
  truth_problems: { type: 'array', items: { type: 'string' } },
  regressions: { type: 'array', items: { type: 'string' } }, ownership_violations: { type: 'array', items: { type: 'string' } },
  quality: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' } },
  required: ['unit', 'clean', 'failures', 'truth_problems', 'summary'] }

const PREP = { type: 'object', properties: {
  unit: { type: 'string' }, files: { type: 'array', items: { type: 'string' } }, pin_files: { type: 'array', items: { type: 'string' } },
  checks: { type: 'array', items: { type: 'string' } }, failures_unit: { type: 'array', items: { type: 'string' } },
  failures_also_at_head: { type: 'array', items: { type: 'string' } }, budgets: { type: 'string' },
  clean: { type: 'boolean' }, summary: { type: 'string' } }, required: ['unit', 'files', 'failures_unit', 'clean', 'budgets'] }

const MSG = { type: 'object', properties: {
  unit: { type: 'string' }, message_path: { type: 'string' }, wrong_claims_fixed: { type: 'array', items: { type: 'string' } },
  truth_problems_on_screen: { type: 'array', items: { type: 'string' } }, ok: { type: 'boolean' } },
  required: ['unit', 'message_path', 'truth_problems_on_screen', 'ok'] }

function ports(u, slot) { return `${u.port + slot * 2} and ${u.port + slot * 2 + 1}` }

const verifyPrompt = (u, round) => `${COMMON}
<role>You are the independent, adversarial checker for unit ${u.key} (${u.title}), round ${round}. Do not trust the engineer's notes; re-derive everything. Build your own clean copy (ports ${ports(u, 1)}; a HEAD-only copy for A/B on ${ports(u, 2)}) with the unit's files (from ${B}/report-${u.key}.json and git status of the unit's owned paths).
Check every acceptance criterion in the SPEC for ${u.key} with evidence; run tsc, vitest, npm run test:python, npm run check:data, a build in the copy, node scripts/check-budgets.mjs, the unit's specs and the smoke set (shell-navigation, page-header, readability, audit-helpers, cosmic-foundation); measure the arrival cost of any lazy view the unit touches with CDP (longest task, time to first heading) against HEAD; look at screenshots at 320, 390, 768, 1440 and 1920 px with motion on and reduced; read every visible word for truth (units, dates, statuses, missing values) and record any problem in truth_problems; check file ownership against the SPEC.
Write your verdict to ${B}/verdict-${u.key}.json too. clean=true only if failures, truth_problems, regressions and ownership_violations are all empty. Stop your copies when done.</role>`

const repairPrompt = (u, round) => `${COMMON}
<repair unit="${u.key}" round="${round}">Read ${B}/verdict-${u.key}.json: fix every failure and truth problem (verify each first; if you judge one wrong, prove it in NOTES.md), plus cheap, correct quality notes. Keep everything else as it is. Re-run the affected checks and the smoke set on a fresh clean copy (ports ${ports(u, 0)}), update NOTES.md with a "repair round ${round}" section and ${B}/report-${u.key}.json.</repair>`

async function prep(u) {
  const v = await agent(`${COMMON}
<role>Commit preparation for ${u.key} (${u.title}). READ-ONLY for ${R}. Base: the current \`git -C ${R} rev-parse HEAD\`. Make a clean copy (ports ${ports(u, 3)}) with exactly the unit's files (SPEC ownership checked against git status; include pin files the orchestrator named in the note) and a HEAD-only copy for A/B (ports ${ports(u, 4)}). Run: tsc, vitest, npm run test:python, npm run check:data, build, node scripts/check-budgets.mjs, the unit's specs and the smoke set. Re-run failures alone; A/B persistent ones against HEAD. failures_unit lists only failures that do not also fail at HEAD under the same conditions. clean=true only if failures_unit is empty and every budget passes. Stop your copies.</role>`, { label: `prep:${u.key}`, phase: 'Commit prep', schema: PREP })
  if (!v) return { v: null }
  const m = await agent(`${COMMON}
<role>Write and fact-check the git commit message for ${u.key} (${u.title}). READ-ONLY for the repository. Files: ${JSON.stringify(v.files)} plus pins ${JSON.stringify(v.pin_files || [])}. Style: the repo's recent cosmic commits (git log -8 --format=%B): subject "cosmic(${u.key}): <what a reader gets>", wrapped body in plain English explaining what changed and why, no model identifiers, ending with exactly these two trailer lines:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014KyJhSwsqrodG1CmrKcL3E
Draft it from the diff (git -C ${R} diff HEAD -- <files> and the untracked files), then fact-check every claim against the code and data and fix any wrong one (list them). Then audit what the pages say on screen (open them on a clean copy, ports ${ports(u, 5)}): every count's unit word, every date's status (checked, imported, announced, unverified), every status's source, every missing value; list each problem with file:line in truth_problems_on_screen. Write the message to ${O}/msg-${u.key}.txt. ok=true only if the message is accurate and truth_problems_on_screen is empty.</role>`, { label: `message:${u.key}`, phase: 'Commit prep', schema: MSG })
  return { v, m }
}

if (args.pre) {
  phase('Build')
  await agent(`${COMMON}\n${args.pre.prompt}`, { label: args.pre.label, phase: 'Build', schema: REPORT })
}

const results = await pipeline(units, async (u) => {
  let round = 0
  let verdict = null
  if (u.start === 'prep') return { unit: u.key, verdict: null, prep: await prep(u) }
  if (!u.start || u.start === 'build') {
    const resume = u.resumed ? `
<resumed>An earlier build attempt of ${u.key} was cut off by a usage limit (about 08:55 UTC) and the container then rebooted (10:28 UTC): every server, clean copy and test process is gone, but files survived. Your partial work is in the main tree's owned files and in ${B}/${u.key}/ (NOTES.md, pin patches) if it exists. Read them first (and git -C ${R} status / git diff for your owned paths), work out where the attempt stopped${u.stoppedAt ? ` (the task list said: ${u.stoppedAt})` : ''}, continue from there, and do not redo finished work. Stale worktrees from the last attempt may remain under the scratchpad: git -C ${R} worktree prune, and remove any of yours with ${O}/clean-copy.sh --stop <name> before reusing a name.</resumed>` : ''
    await agent(`${COMMON}${resume}
<build unit="${u.key}">Build unit ${u.key} (${u.title}) exactly as the SPEC describes, in the main tree's owned files only. Use ports ${ports(u, 0)} for your clean copy. Meet every acceptance criterion, add the tests the SPEC lists, run the checks and the smoke set on a clean copy, and write NOTES.md and the report.</build>`, { label: `build:${u.key}`, phase: 'Build', schema: REPORT })
  }
  if (u.start === 'repair') { round = 1; await agent(repairPrompt(u, round), { label: `repair:${u.key}:${round}`, phase: 'Repair', schema: REPORT }) }
  for (;;) {
    verdict = await agent(verifyPrompt(u, round), { label: `verify:${u.key}:${round}`, phase: 'Verify', schema: VERDICT })
    if (!verdict) return { unit: u.key, verdict: null }
    log(`${u.key} round ${round}: clean=${verdict.clean} failures=${verdict.failures.length} truth=${verdict.truth_problems.length}`)
    if (verdict.clean) break
    if (round >= 3) return { unit: u.key, verdict }
    round++
    await agent(repairPrompt(u, round), { label: `repair:${u.key}:${round}`, phase: 'Repair', schema: REPORT })
  }
  return { unit: u.key, verdict, prep: await prep(u) }
})
return results
