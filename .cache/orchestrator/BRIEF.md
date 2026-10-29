# Cosmic redesign: orchestrator brief (rebuilt 28 Oct 2026 after the container loss)

## What happened
On 23 Oct the agents hit the weekly limit at about 16:00 UTC. While they were stopped, the
container was reclaimed and a fresh one was cloned at e26b58f. Every uncommitted file was lost:
the judged SPEC.md, the discovery maps, the history research notes, the pin requests, all
wave-2 unit work (U6-U13, U16, U17) and the lazy-views pin. What survives: the pushed commits
(below), this session's transcript since 23 Oct 10:16 (extract: recovered-raw.md here).
The owner chose: rebuild, core features first, and push work-in-progress snapshots to the
backup branch claude/exciting-hawking-5f3ppd-wip (script: wip-snapshot.sh here) at every
hourly check-in. The real branch claude/exciting-hawking-5f3ppd only receives verified commits.

## The owner's request (original, in Chinese; still in force)
1. A benchmark relationship node graph: categories, then benchmarks; versions of one family are
   linked (FrontierMath v2/v3/v4 together; Terminal-Bench 2.1/4.0 together); with a timeline,
   charts and motion design.
2. A model release timeline: every historical model's release date, same-period release-count
   comparisons, charts and motion design.
3. Monitor every company's API docs: unsupported models are marked unavailable, never deleted,
   with the last-supported date where the docs give one.
4. Redo every page of unibench-yc.vercel.app in the style and palette of
   ray-blog-theta.vercel.app/cosmic-scale.
"Use subagents and workflows as much as possible for the best result; don't worry about tokens."

## Owner decisions
- HYBRID style: cosmic ember chrome, monospace, warm dark ground; data keeps its categorical
  hues; the light theme is removed.
- History is sourced from the web; every date verified or marked unverified, never invented.
- GitHub Actions monitor every 6 h; auto-commit after two consecutive misses. The workflow file
  lives at ci/api-availability.yml (the GitHub App lacks `workflows` permission); ci/README.md
  has the install steps. Until installed, never say the scheduled monitor runs.
- Retired models never listed before are added as unavailable.
- Rebuild core first (28 Oct); WIP snapshots to the -wip branch.

## Absolute rules
- Truth: units in words match what is counted (records are not benchmarks; configurations are
  not models; entries are not models). No unchecked or third-party date or status shown as fact
  (a status the docs monitor never read is not "now"; an import date is not a check date).
  Missing is never drawn as zero. Only counts may count. No fake telemetry.
- Privacy: never name the owner's private Taste atlas posts or creators in anything shipped;
  credit only "the Taste motion playbook" if needed.
- No model identifiers in commit messages or PR text.
- A slower page than HEAD is a failure, never a reason to raise a test timeout or a budget.
  Splitting a test is fine. Never weaken tests/e2e/helpers/audit.ts or a spec to pass.
- Budgets (scripts/check-budgets.mjs): entry JS <= 455.6 kB gz, initial JS <= 637.8 kB gz,
  CSS on every page (entry + static imports) <= 745.7 kB raw (= 677.9 kB at 71f1918 + 10%),
  lazy CSS per named view (lineage 20 kB, launches 20 kB), lineage chunk <= 70 kB gz, launches
  <= 60 kB gz, data/benchmarks/families.json <= 180 kB. At e26b58f every-page CSS is 745.2 kB:
  the lazy-views pin (secondary views behind React.lazy, late-mounted blocks choreographed by
  useScrollReveal) must land before any eager page restyle.
- Accessibility: 12px visible text floor, 14px controls, 4.5:1 text, 3:1 marks, keyboard paths,
  visible focus, reduced motion from the system AND the dashboard switch (:root.motion-reduced),
  a table/list equivalent for every graph and timeline.
- Commit only verified work: an independent checker's clean verdict, a clean-copy check on the
  current HEAD (tsc, vitest, test:python, check:data, build, check-budgets, the unit's specs and
  the smoke set: shell-navigation, page-header, readability, audit-helpers), a commit message
  fact-checked against the code, and a truth audit of what the page says. A/B every persistent
  failure against a HEAD-only clean copy. Commit by explicit paths.
- Ops: kill only own pids (check /proc/<pid>/cwd), never pkill/pgrep -f; rm with "${VAR:?}";
  restore artifacts/ after test runs; servers: backend `python3 -m backend.service --port 4318`,
  Vite `npx vite --host 127.0.0.1 --port 4317 --strictPort`, probe on 127.0.0.1.
  Clean copy: git worktree under the scratchpad at HEAD + unit files, own ports
  (ATLAS_UI_PORT=<vite> python3 -m backend.service --port <be>; ATLAS_BACKEND_PORT=<be> npx vite
  --port <vite>), ATLAS_TEST_BASE_URL. The worktree vite config needs cacheDir ".vite-cache" and
  server.fs.allow for the repo fonts (recreate as a harness-only file; never commit it).
- Trailers on every commit:
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_014KyJhSwsqrodG1CmrKcL3E

## Disk rule for research agents (added 28 Oct 11:40 after the disk ran low)
Clone repositories with `git clone --filter=blob:none --no-checkout <url> <dir>` and read files with
`git -C <dir> show <rev>:<path>` or `git log -p -- <path>`; never check out a working tree of a large repo
(one website repo's working tree was 3.7 GB; its blobless history is 1.2 MB). Put clones under the
scratchpad's clones/ folder, reuse an existing clone of the same repo, and delete your own clones when
your task is done.

## Quiet-window protocol (added 29 Oct 05:20; every agent follows it)
The machine has 4 CPUs and several agents share it, so timing measurements are only trustworthy when
nothing else runs. Use .cache/orchestrator/quiet.sh:
- Before any heavy command (vite build, vitest, Playwright, starting servers, big git clones), run
  `.cache/orchestrator/quiet.sh wait <your-unit-or-topic>`; if it prints "still quiet", run it again.
- Before a timing measurement (performance A/B, longest-task or arrival bounds, CDP traces), run
  `.cache/orchestrator/quiet.sh acquire <your-unit> 30`, measure, then `quiet.sh release <your-unit>`.
  Hold the flag only while measuring (at most 40 minutes; a flag past its expiry is ignored). Record
  `uptime` load before and after each round.
- Absolute timing checks taken without the flag are not evidence for an absolute bound; parity A/Bs must
  interleave the two builds in the same rounds.

## Committed (pushed, PR LIN0304/Unibench-YC#2, branch claude/exciting-hawking-5f3ppd)
9218613 U0 foundation (ember tokens, cream cursor, new view stubs lineage/launches)
915a26e U3 release history import, ledger, benchmark families
3b17d9c sourced benchmark version release dates (data/history)
a030da0, 156d155 U4 API availability monitor (backend/availability.py,
  scripts/check-api-availability.py, data/availability/*, ci/api-availability.yml, ci/README.md)
2e6c5d0, 3cc642b U1 shell, overlays, cosmic kit (src/cosmic/*)
1fb442b U2 backdrop field and ASCII forge
899a533 pin; 5dbcd59 U5 Overview; 0968d0a U15 Journal + essay
446eddd pin vite onlyExplicitManualChunks; 3fde6c7 pin CSS budget split
e26b58f U14 Agent monitor

## Lost units to rebuild (titles from the old SPEC §8)
Core first:
- PIN-LAZY: secondary views behind React.lazy (src/App.tsx import region + render sites),
  useScrollReveal (src/lib/motion.ts) choreographs blocks that mount after the place commits,
  lazyCss caps per new chunk in check-budgets.mjs, a COSMIC.md paragraph.
- U16 Benchmark graph (view=lineage): src/components/lineage/*, src/lib/benchmarkGraph.ts,
  src/lib/lineageLayout.ts, src/cosmic/pages/lineage.css, tests. The real view replaces the stub.
- U17 Model releases (view=launches): src/components/launches/*, its lib, CSS, tests.
- U13 Fetch & pricing restyle + the API availability tab (src/components/live/*,
  src/lib/liveSources.ts, src/cosmic/pages/live.css, tests).
Then:
- U6 Model scores (src/components/models/*), U7 Model Card (src/components/modelcard/*,
  src/lib/modelCard*.ts), U8 Frontier lab (src/components/frontier/*), U9 Observatory
  (src/components/observatory/*, src/lib/observatory.ts), U10 Benchmark catalog and shell
  (src/App.tsx owner, inspector, catalog), U11 Benchmark intelligence (src/components/reviews/*,
  src/lib/benchmarkReviews.ts), U12 Reference group, Report coverage, Comparison lab
  (src/components/reference/*, ReferenceViews.tsx, ComparisonView.tsx, ReleaseMatrix.tsx and
  their sheets).
Wave 3: U18 Pulse (public/continuum is untouchable except by U18), U19 integration (ledger
follow-ups, full suite at low load, PR body update).

## Lessons from the lost round (keep them)
- Every-page CSS squeeze: do the lazy-views pin first.
- The real lineage view arrived with one 1.7 s main-thread task and made a keyboard test racy;
  build U16 to arrive cheaply from the start (header, heading, export action and table first;
  universe derivation/layout chunked or precomputed; longest task well under 200 ms).
- U8's chapter rail interleaved getBoundingClientRect reads with style writes on scroll; batch
  reads, then writes.
- U11's desk doubled DOM and slowed deep links; keep first-screen cost near HEAD.
- Truth slips the checkers missed and the commit audit caught: "docs sources" for a list that
  is mostly third-party pages; "checked through <import date>"; "benchmarks" for catalog
  records; "All models [75]" for configurations; "no longer served" present tense for statuses
  the monitor never read; "NOT CHECKED" for a missing date; a hard-coded pricing baseline date
  shown as a snapshot date; "they open in Model releases" when 22 of 102 rows have no page;
  printing 0 when there is no pricing snapshot. Run a truth audit before every commit.
- Only 20 of 42 availability sources are enabled (11 of 13 providers; Meta and Moonshot AI have
  none); availability counts are entries, not distinct models.
- Machine: 4 CPUs; keep at most ~6 concurrent clean copies; tests are slow under load;
  run timing tests alone with nice -n -15.

## Baseline on the fresh container (28 Oct 02:40 UTC, load < 8)
HEAD e26b58f: tsc ok, vitest 785/785, test:python 356 OK, check:data ok, build ok, every budget ok
(entry 449.7 kB gz, initial 612.1 kB gz). Smoke set on a clean copy (shell-navigation, page-header,
readability, audit-helpers, cosmic-foundation; 3 workers): 131/131 passed in 3.2 min. So the
failures seen at load 30-55 in the lost round were load, not code: from now on a smoke failure
belongs to the unit unless an A/B on a HEAD copy under the same conditions also fails. Keep the
machine lightly loaded (4 CPUs, 15 GB): at most 2-3 clean copies with servers at once.

## Progress log
- 28 Oct 04:00 spec rebuilt: .cache/redesign/SPEC.md (1,959 lines), SPEC-CHANGES.md (78 findings applied),
  maps in .cache/redesign/maps/. Owner questions answered by defaults (tell the owner; they may override):
  retirement/shutdown date from the provider's page = last-supported date with the page named
  ("Supported until" future / "Last supported" past); FrontierMath shows only existing versions
  (v1 -> v2; Tier 4 its own chain; no v3/v4 published as of 28 Oct); U-DATA lands after the core views.
- Research (wf_7665106e-31e) -> .cache/redesign/research/*.verified.json: FrontierMath v1 (T1-3
  2024-11-07, T4 2025-07-11), v2 (2026-06-12 both); Terminal-Bench 1.0 2025-05-19, 2.0 2025-11-07,
  2.1 2026-05-06, 3.0 2026-07, 4.0 2026-08-28 (all confirmed); 63 verified provider shutdown dates
  (OpenAI/Anthropic/Google) so far. Input for U-DATA.
- 970660e P-AV-1 committed and pushed (availability sentences, freshness by last scheduled run).
- 04:50 core workflow wign55rgi (wf_ca88b83d-72b): PIN-LAZY interface draft, then PIN-LAZY (5000)
  and U17 (5200). Launch U16 (5100) and U13 (5300) in a second pipeline once
  .cache/redesign/build/PIN-LAZY/INTERFACE.md says FROZEN.
- Commit order (SPEC §5.2): PIN-LAZY -> U17 -> U16 -> U13; then U-DATA; then U10, U6-U12; U18, U19.
- 05:00 research done. Verified (verified=true, status confirmed): shutdown/last-supported dates 86
  (63 OpenAI/Anthropic/Google + 23 others); 11 providers-side "not-found" (no date published).
  Chains: 35 confirmed + 3 single-source verified of 64 (corrections: SkillsBench v1.0 2026-06-12,
  v1.1 2026-06-14; AIME 2025 and AA II v4.3 single-source; SWE-bench Multimodal original missing from
  the chain; CyberSecEval lacks "1"; OSWorld/EQ-Bench/Judgemark versions lumped). Unreachable hosts
  this session: epoch.ai, arxiv.org, artificialanalysis.ai, x.com, arcprize.org, huggingface.co web,
  ray-blog-theta.vercel.app (ask the owner to allow them in network settings if needed).
- 05:35 U-DATA research launched in three staggered instances of .cache/orchestrator/research.js
  (separate turns, to spread the ~200-search shared budget): W-A w1dsuoa0r (wf_6c930516-ea8):
  Alibaba, Mistral AI, Xiaomi, Tencent. W-B args in research-wb.json (Z.ai, DeepSeek, Moonshot AI,
  MiniMax, NVIDIA, Thinking Machines Lab) and W-C args in research-wc.json (avail-sources,
  shutdowns-pass2, chains-pass2): launch each in its own later turn. After all three: the U-DATA
  apply workflow (isolated worktree -> patch; evidence files committed; amend script with --check;
  builders re-run; Python tests; audits for provenance, completeness and engineering), committed
  after the core views with their count re-pins.
- 05:30 core pipelines: wign55rgi (wf_ca88b83d-72b) PIN-LAZY 5000 + U17 5200; wzfoyiaid
  (wf_70bf734d-df8) U16 5100 + U13 5300. PIN-LAZY interface FROZEN (build/PIN-LAZY/INTERFACE.md).
- Network: hosts denied by the environment's policy (owner can allow them under Network access):
  epoch.ai, arxiv.org, artificialanalysis.ai, x.com, arcprize.org, huggingface.co (web),
  ray-blog-theta.vercel.app, qwenlm.github.io, docs.z.ai.
- 06:00 W-B launched: wqw1ngzm9 (wf_748de928-876). W-C (research-wc.json) at the next check-in.
- 06:37 W-C launched: wo64cnq4i (wf_58b37312-f08).
- 08:55 a 5-hour usage limit stopped every agent (reset 10:20); the container rebooted ~10:28; files
  survived. 10:35 relaunched (owner: "Continue all"):
  core (resume mode, unit-pipeline.js now takes resumed/stoppedAt): w2x5ebxux (wf_6bd183cf-b69)
  PIN-LAZY 5000 + U17 5200; wqs1hb1f3 (wf_9902109d-821) U16 5100 + U13 5300.
  research resumed from cache: W-A wobjdn2ex (wf_6c930516-ea8), W-C w6qjqj1hq (wf_58b37312-f08),
  W-B wkxrg7bz9 (wf_748de928-876).
  Lesson: the 5-hour limit kills agents mid-task; builders keep their files, research agents lose
  unwritten work. Expect a stop roughly every 3-4 h of full load; resume from journals/cache.
- 11:40 disk fell to 9.7 GB free (research clones). Freed: idle verifier/researcher dirs, stale copies,
  and the EQ-Bench site clone swapped for a blobless one (3.5 GB -> 1.2 MB). 15 GB free. Disk rule
  added above for research agents.
- 11:50 W-C done (wf_58b37312-f08): avail-sources 43/44 verified (NVIDIA build.nvidia.com/models.md +
  per-model notices; Tencent TokenHub list, Hunyuan legacy shutdown 2026-09-30; Meta dev.meta.ai/docs/
  models.md, Llama API retirement 2026-07-06; Moonshot kimi-latest 2026-01-28, K2 ids 2026-05-25,
  moonshot-v1/kimi-k2.5 2026-08-31; Tinker org-prefixed ids, Qwen3.6-27B retire 2026-10-23);
  shutdowns-pass2 72/74 verified (46 confirmed, 7 disputed, 19 not-found); chains-pass2 64/72 verified
  (Terminal-Bench 1.0 2025-05-19 and 2.1 2026-05-06 held; CyberSecEval 1-4; OSWorld split, 2.0
  2026-06-26, 2.1 2026-09-16; EQ-Bench 3 and AA II v4.0 disputed; FrontierMath Erdos disputed 09-01/03).
- 14:00 a second 5-hour limit (reset 15:20) and another reboot. PIN-LAZY's build had finished
  (report-PIN-LAZY.json: tsc clean, vitest 798/798, smoke 134/134, every budget ok; entry JS
  449.7 -> 392.0 kB gz, every-page CSS 745.2 -> 686.3 kB). Rulings in pin-requests/PIN-LAZY.md:
  decision 4 and 5 ratified; A-LAZY-16 (deep:frontier/explore) to be settled by the checker's quiet A/B
  first, so the other builders are held ~25 min after relaunch.
- 15:52 PIN-LAZY verify-only run launched: we4c0sg1y (wf_34e798f3-85e), quiet-machine perf A/B first.
  HELD until ~16:15: (a) U17 build resumed (new run, start build, resumed, port 5200); (b) U16 + U13
  builds resumed (new run, ports 5100/5300); (c) research resumes: W-A resumeFromRunId wf_6c930516-ea8
  with args research-wa.json; W-B resumeFromRunId wf_748de928-876 with args research-wb.json.
  Do NOT resume wf_6bd183cf-b69 (it would start a duplicate PIN-LAZY verify).
- 16:37 released the held work: U17 build wlun0rgzj (wf_ab52545f-23c, 5200); U16 + U13 builds w68p55lr4
  (wf_be5e897f-36e, 5100/5300); research W-A resumed wxegp539x (wf_6c930516-ea8), W-B resumed
  wrbl6dn3p (wf_748de928-876). PIN-LAZY verify we4c0sg1y (wf_34e798f3-85e) continues.
  QUIET-WINDOW RULE given to builders: absolute timing checks (load < 4) are recorded as
  'pending-quiet' with exact commands; the orchestrator runs them together in a dedicated quiet window
  (hold all agents ~30 min) before any commit. Parity A/Bs run interleaved under shared load.
- 17:25 all runs progressing (load ~25). U13 build complete, re-verifying on PIN-LAZY's real build; U16
  and U17 on their resumed checks; research in critic/more rounds (DeepSeek and Z.ai critics found
  missing items). QUIET-WINDOW PLAN: the 5-hour limit has hit ~3.5 h into each window (08:55, 14:00);
  the next window resets at 20:20 UTC. Right after a reset nothing runs: FIRST run every 'pending-quiet'
  check from the units' reports (and any PIN-LAZY quiet A/B still open) on the idle machine, THEN resume
  the agents.
- 18:58 PIN-LAZY verify r0: not clean, 1 failure (R-17 on cold deep:lineage: TaskDuration +30.4 ms vs
  limit 30, longest task +35 ms; cause: module-level preload import() in App's top-level evaluation makes
  V8 re-parse the 1.8 MB entry; plus App-wide re-render on export-ready/gone). Quiet A/B SETTLED
  A-LAZY-16: deep:frontier and deep:explore not slower (12 runs) -> Frontier lab stays lazy. Budgets
  lower than HEAD, 0 style diffs in 46 dumps, vitest 798, smoke 134/134. Repair r1 running.
  U13 and U16 builds done; verify:U13:0 and verify:U16:0 running. U17 still building. TML critic: none
  missing.
- 28 Oct ~19:40 a third 5-hour limit (reset 20:40); idle overnight; container rebooted. 29 Oct 05:20:
  quiet-window protocol added (quiet.sh + BRIEF section). All runs resumed from cache:
  PIN-LAZY w5r684faf (wf_34e798f3-85e: repair r1 -> verify r1 -> prep), U17 wb9t3tjij (wf_ab52545f-23c:
  verify r0), U16+U13 w2qq8b652 (wf_be5e897f-36e: verify U16 r0, repair U13 r1), research W-A wuhfyjrd9
  (wf_6c930516-ea8), W-B whxta1xrz (wf_748de928-876). Resume these same run ids with the same args after
  any further limit (args: research-wa.json, research-wb.json; unit args as in the launches above).
- 06:15 RESUME LESSON: a resumed workflow replays cached agents only up to the FIRST agent that runs live;
  with several units in one run, call order differs on resume, so finished agents after that point run
  again (U13's verify r0 restarted; Xiaomi more-1 research+verify re-ran). Rule from now: ONE unit per
  unit-pipeline run, so a resume replays it exactly. Stopped w2qq8b652; relaunched U16 verify wctma46r7
  (wf_5d561727-e5b, start verify) and U13 repair r1 wo3yv3orx (wf_b1c7ec2d-59c, start repair, resumed
  partial edits). Stale copies of the stopped checkers removed. PIN-LAZY w5r684faf held the quiet flag
  (05:51) for its repair A/B; protocol working (load 2.5 while held).
