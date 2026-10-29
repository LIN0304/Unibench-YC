export const meta = {
  name: 'udata-research',
  description: 'U-DATA research: per topic, source every claim (primary first), verify independently, and for release batches loop a completeness critic until no missing model remains',
  phases: [
    { title: 'Research', detail: 'one researcher per topic' },
    { title: 'Verify', detail: 'independent re-check of every claim, different methods' },
    { title: 'Complete', detail: 'critic lists what is still missing; researched and verified until dry' },
  ],
}

const R = '/home/user/Unibench-YC'
const OUT = R + '/.cache/redesign/research'
const topics = args.topics // [{ key, kind: 'release' | 'other', prompt }]

const COMMON = `
<context>
UniBench (repo ${R}) is a benchmark and model-release dashboard. Read ${R}/.cache/orchestrator/BRIEF.md (the owner's request and the absolute truth rules), SPEC.md §0.2 and §4 "U-DATA" in ${R}/.cache/redesign/SPEC.md, and the data maps ${R}/.cache/redesign/maps/data-timeline.md (release history, ledger, coverage gaps, lifecycle, availability) and data-graph.md (benchmark families and versions). The current data is in ${R}/data/history/{releases,lifecycle,benchmark-families,coverage,manifest}.json, ${R}/data/releases/ledger.json and ${R}/data/availability/*.json. Earlier verified research is in ${OUT}/*.verified.json.
You are READ-ONLY for the repository: write only your own output files under ${OUT} (mkdir -p it). Never edit data/**.
</context>
<rules>
- Truth (absolute): never invent a date, version or status. A claim is "confirmed" only when a primary source (the maker's own page, release notes, GitHub release/tag/commit, model repo, paper record, or official social post) or two independent secondary sources state it; otherwise "single-source", "disputed" (sources disagree; give each) or "not-found". Absence is "none found", never "no".
- Record exactly how each source was read: "fetched" (you opened the page and saw the quote), "git" (cloned or read the repo and saw it), "connector" (an MCP connector such as Hugging Face returned it), or "search-summary" (only a search result title/excerpt). A claim resting only on search summaries is never "confirmed".
- Quote the exact passage (<= 300 chars) that states the value. Give ISO dates with precision (day/month/year). Distinguish kinds: announcement, api-availability (the id became callable), ga, preview, open-weights (weights published), paper (first version), deprecation, shutdown/retirement.
- Network: some hosts fail in this session (epoch.ai, arxiv.org, artificialanalysis.ai, x.com, arcprize.org, huggingface.co web, qwenlm.github.io, docs.z.ai and others). Do not retry a failing host more than once. Good alternatives: GitHub (git clone --filter=blob:none, release and tag pages, commit dates, README/CHANGELOG history), the Hugging Face MCP connector (hub_repo_details / hf_fs for model repos: creation and first-commit dates, model cards; papers metadata), provider docs mirrored on GitHub, package registries (PyPI/npm release dates of SDKs that add a model id), and WebSearch for leads (then confirm the lead at a primary source).
- WebSearch is scarce: earlier runs found a shared budget of about 200 searches per turn across all agents, and whole batches lost search when it ran out. Use at most 25 WebSearch calls ("standard" mode) and only for leads; confirm through GitHub, the Hugging Face connector or WebFetch. If WebSearch stops answering, say so in "open" and continue with the other routes; never fill a gap with a guess.
- Load WebSearch, WebFetch and connector tools with ToolSearch. Today is 2026-10-28. Never put credentials, emails or session URLs in your output.
</rules>`

const CLAIMS = { type: 'object', properties: {
  topic: { type: 'string' },
  claims: { type: 'array', items: { type: 'object', properties: {
    subject: { type: 'string' }, provider: { type: 'string' }, family: { type: 'string' },
    apiIds: { type: 'array', items: { type: 'string' } }, field: { type: 'string' },
    kind: { type: 'string' }, value: { type: 'string' }, precision: { type: 'string' },
    status: { type: 'string', enum: ['confirmed', 'single-source', 'disputed', 'not-found'] },
    action: { type: 'string', enum: ['add', 'correct', 'confirm', 'none'] },
    existingRef: { type: 'string' },
    sources: { type: 'array', items: { type: 'object', properties: {
      url: { type: 'string' }, title: { type: 'string' }, quote: { type: 'string' },
      read: { type: 'string', enum: ['fetched', 'git', 'connector', 'search-summary'] },
      kind: { type: 'string' } }, required: ['url', 'quote', 'read'] } },
    note: { type: 'string' } }, required: ['subject', 'field', 'value', 'status', 'sources'] } },
  open: { type: 'array', items: { type: 'string' } },
  summary: { type: 'string' } }, required: ['topic', 'claims', 'summary'] }

const MISSING = { type: 'object', properties: {
  missing: { type: 'array', items: { type: 'object', properties: { subject: { type: 'string' }, why: { type: 'string' }, lead: { type: 'string' } }, required: ['subject', 'why'] } },
  summary: { type: 'string' } }, required: ['missing', 'summary'] }

function verifyPrompt(t, file, outFile) {
  return `${COMMON}
<verify topic="${t.key}">You are an independent, adversarial verifier. For EVERY claim in ${file}: re-read each cited source yourself (prefer a different route than the researcher where possible: git instead of a web page, the connector instead of search), confirm the page/repo exists, the quoted passage (or an equivalent one) is there, and it supports this exact value for this exact subject. Correct wrong values, statuses, kinds, precisions and "read" labels; downgrade anything resting only on search summaries to at most single-source; add better primary sources you find. Add to each claim "verified": true|false and "verifier_note" (what you checked and how). Write the result to ${outFile} (same shape). Return the structured result of that file.</verify>`
}

const results = await pipeline(topics,
  (t) => agent(`${COMMON}\n<topic key="${t.key}">${t.prompt}\nWrite your result as JSON to ${OUT}/${t.key}.json (the same shape as your structured output). Put anything you could not settle in "open".</topic>`, { label: `research:${t.key}`, phase: 'Research', schema: CLAIMS }),
  (r, t) => r ? agent(verifyPrompt(t, `${OUT}/${t.key}.json`, `${OUT}/${t.key}.verified.json`), { label: `verify:${t.key}`, phase: 'Verify', schema: CLAIMS }) : null,
  async (v, t) => {
    if (!v || t.kind !== 'release') return v
    // Loop until dry: a critic looks for releases the batch still lacks; each round's finds are
    // researched and verified into their own files. At most two extra rounds.
    const seen = new Set(v.claims.map((c) => (c.subject || '').toLowerCase()))
    let dry = 0
    for (let round = 1; round <= 2 && dry < 1; round++) {
      const m = await agent(`${COMMON}
<critic topic="${t.key}" round="${round}">You are a completeness critic for the release history of ${t.key}. Read ${OUT}/${t.key}.verified.json${round > 1 ? ` and ${OUT}/${t.key}.more-${round - 1}.verified.json` : ''}, the provider's rows in ${R}/data/history/releases.json and ${R}/data/releases/ledger.json, and its gap notes in ${R}/data/history/coverage.json. Using independent routes (the maker's model list/changelog pages, its GitHub org and Hugging Face org listings via the connector, SDK changelogs, search), list every model release since 2023-01-01 (LLMs, multimodal, coding, reasoning, embedding/rerank and speech/image/video models if the maker ships them as models) that is still missing from both the verified claims and the existing rows, or whose existing date looks wrong. Do not repeat anything already covered. Return only genuinely missing items with a lead (URL or search term).</critic>`, { label: `critic:${t.key}:${round}`, phase: 'Complete', schema: MISSING })
      const fresh = (m?.missing || []).filter((x) => !seen.has((x.subject || '').toLowerCase()))
      if (!fresh.length) { dry++; log(`${t.key}: critic round ${round} found nothing new`); break }
      fresh.forEach((x) => seen.add((x.subject || '').toLowerCase()))
      log(`${t.key}: critic round ${round} found ${fresh.length} missing`)
      const more = `${OUT}/${t.key}.more-${round}`
      const r2 = await agent(`${COMMON}\n<topic key="${t.key}" round="${round}">Research ONLY these missing releases for ${t.key}, with the same rules and output shape: ${JSON.stringify(fresh)}\nWrite ${more}.json.</topic>`, { label: `research:${t.key}:more-${round}`, phase: 'Complete', schema: CLAIMS })
      if (r2) await agent(verifyPrompt(t, `${more}.json`, `${more}.verified.json`), { label: `verify:${t.key}:more-${round}`, phase: 'Complete', schema: CLAIMS })
    }
    return v
  })

return results.map((r, i) => ({ topic: topics[i].key, claims: r ? r.claims.length : 0, verified: r ? r.claims.filter((c) => c.verified).length : 0, summary: r ? r.summary : 'no result' }))
