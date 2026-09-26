import { domains, ontologyFacets } from "./ontology";

export interface ClassifiableBenchmark {
  id?: string;
  name: string;
  family?: string | null;
  version_or_track?: string | null;
  category?: string | null;
  kind?: string | null;
  canonical_url?: string | null;
  code_url?: string | null;
  dataset_url?: string | null;
  paper_url?: string | null;
  discovery_platform?: string | null;
  verification_status?: string | null;
  availability?: string | null;
  notes?: string | null;
  evidence_url?: string | null;
}

export interface BenchmarkClassification {
  primaryDomain: string;
  domains: string[];
  leaves: string[];
  facets: Record<string, string[]>;
  rationale: string[];
  confidence: "inferred" | "reviewed" | "unresolved";
}

interface ClassificationRule {
  id: string;
  pattern: RegExp;
  leaves: string[];
  facets?: Record<string, string[]>;
}

export const classificationVersion = "1.0.0";

/** Rules annotate the imported catalog. They do not verify benchmark methods or scores. */
const identityRules: ClassificationRule[] = [
  {
    id: "visual-tool-reasoning",
    pattern: /^VisualToolBench$/i,
    leaves: ["multimodal.visual-reasoning", "agents.tools"],
    facets: {
      inputModality: ["text", "image"],
      outputModality: ["text"],
      interaction: ["tool-use", "dialogue"],
      evaluation: ["model-judge"],
    },
  },
  {
    id: "babyvision-generative-output",
    pattern: /^BabyVision-Gen$/i,
    leaves: ["multimodal.visual-reasoning"],
    facets: {
      inputModality: ["text", "image"],
      outputModality: ["image", "video"],
    },
  },
  {
    id: "audio-response-track",
    pattern: /^AudioMultiChallenge.*Audio Output/i,
    leaves: [],
    facets: { outputModality: ["audio"] },
  },
  {
    id: "text-response-track",
    pattern: /^AudioMultiChallenge.*Text Output/i,
    leaves: [],
    facets: { outputModality: ["text"] },
  },
  {
    id: "speech-to-text-output",
    pattern: /^AA Speech-to-Text/i,
    leaves: [],
    facets: { outputModality: ["text"] },
  },
  {
    id: "speech-to-speech-output",
    pattern: /^AA Speech-to-Speech/i,
    leaves: [],
    facets: { outputModality: ["audio"] },
  },
  {
    id: "arena-web-interface",
    pattern:
      /(?:DesignArena|Arena).*?(?:frontend|website|ui components|data visualization|image to html|image to web app|web apps|webdev|builders|html slides)/i,
    leaves: ["coding.frontend", "coding.design", "creative.design"],
  },
  {
    id: "arena-fullstack",
    pattern: /(?:DesignArena|Arena).*fullstack|DSBench FullStack/i,
    leaves: ["coding.frontend", "coding.backend", "coding.design"],
  },
  {
    id: "arena-game-dev",
    pattern: /DesignArena.*game dev/i,
    leaves: ["coding.frontend", "coding.design", "creative.design"],
  },
  {
    id: "arena-mobile-app",
    pattern: /DesignArena.*(?:mobile apps|android native)/i,
    leaves: ["coding.frontend", "coding.design"],
  },
  {
    id: "arena-video-track",
    pattern:
      /(?:DesignArena|Arena|AA).*?(?:(?:image|text|multimodal).*to.*video|video(?: editing| edit|$))/i,
    leaves: ["creative.video"],
    facets: { outputModality: ["video"] },
  },
  {
    id: "arena-image-track",
    pattern:
      /DesignArena.*(?:—|-) (?:image(?: editing)?|graphic design|logo)$/i,
    leaves: ["creative.visual", "creative.design"],
    facets: { outputModality: ["image"] },
  },
  {
    id: "arena-spatial-design",
    pattern:
      /DesignArena.*3D Design|3DCodeBench|PartBench|CADGenBench|Valkyrie/i,
    leaves: ["creative.3d", "professional.engineering"],
  },
  {
    id: "svg-art",
    pattern: /SVG|ASCII Art/i,
    leaves: ["creative.design", "coding.design"],
  },
  {
    id: "arena-slides",
    pattern: /DesignArena.*slides/i,
    leaves: ["professional.office", "creative.design"],
  },
  {
    id: "arena-text-track",
    pattern: /^Arena Text(?:$| — (?:English|Japanese)$)/i,
    leaves: ["language.dialogue"],
  },
  {
    id: "arena-code-track",
    pattern:
      /^Arena Text.*Coding|VoiceCodeBench|Vibe Code Bench|MiniMax VIBE|Kimi Code Bench|Zai Code Bench/i,
    leaves: ["coding.algorithms"],
  },
  {
    id: "arena-agent-track",
    pattern: /^Arena Agent/i,
    leaves: ["agents.workflow", "professional.work-products"],
  },
  {
    id: "arena-vision-track",
    pattern: /^Arena Vision/i,
    leaves: ["multimodal.image"],
  },
  {
    id: "arena-document-track",
    pattern: /^Arena Document/i,
    leaves: ["multimodal.documents"],
  },
  {
    id: "arena-search-track",
    pattern: /^Arena Search/i,
    leaves: ["retrieval.web"],
  },
  {
    id: "rsi-engineering",
    pattern:
      /RSI|MLS-Bench|LM Training|Parameter Golf|Harness Engineering|Post-Training/i,
    leaves: ["coding.ml", "science.discovery"],
  },
  {
    id: "tax-and-finance",
    pattern: /Tax Agent|CorpFin|MortgageTax|TaxEval|BankerToolBench/i,
    leaves: ["professional.finance"],
  },
  {
    id: "healthcare-workflows",
    pattern: /MedCode|MedScribe|MedCalc|BioMysteryBench/i,
    leaves: ["professional.healthcare", "science.medicine"],
  },
  {
    id: "repository-additional",
    pattern:
      /Code Migration|ProgramBench|SWE-Marathon|FrontierSWE|CursorBench|APEX-SWE|NL2RepoBench|MirrorCode|ClassEval|PatchEval/i,
    leaves: ["coding.repository", "coding.testing"],
  },
  {
    id: "agent-tools-additional",
    pattern:
      /SkillsBench|MCPMark|Toolathlon|AppWorld|ContractBench|PinchBench|WildClawBench|Backbone Breaker/i,
    leaves: ["agents.tools", "agents.workflow"],
  },
  {
    id: "professional-additional",
    pattern:
      /JobBench|OfficeQA|ProfBench|SaaS-Bench|Public Benefits|Pre-Flight/i,
    leaves: ["professional.work-products", "agents.workflow"],
  },
  {
    id: "games-additional",
    pattern:
      /Time Horizon Index: KSP|Poker Agent|Earthborne Rangers|HangmanBench/i,
    leaves: ["agents.games", "agents.planning"],
  },
  {
    id: "metr-horizon",
    pattern: /METR Time Horizon/i,
    leaves: ["agents.planning", "coding.repository"],
  },
  {
    id: "speech-conversion",
    pattern: /Speech-to-Text|Speech-to-Speech|VoiceEQ|VoiceBench/i,
    leaves: ["multimodal.speech"],
    facets: { inputModality: ["audio"] },
  },
  {
    id: "science-additional",
    pattern:
      /BixBench|CORE-Bench|Frontier-CS|FrontierScience|SciKnowEval|ArxivRollBench|scBench/i,
    leaves: ["science.discovery", "science.data"],
  },
  {
    id: "gpu-engineering-additional",
    pattern: /ComputeEval/i,
    leaves: ["coding.systems", "coding.ml"],
  },
  {
    id: "hardware-engineering",
    pattern: /ChipBench|CVDP|EEBench/i,
    leaves: ["professional.engineering", "coding.systems"],
  },
  {
    id: "web-research-additional",
    pattern:
      /AssistantBench|ResearchRubrics|DeepSearchQA|WideSearch|FRAMES|information-retrieval subset/i,
    leaves: ["retrieval.web", "agents.research"],
  },
  {
    id: "web-agent-additional",
    pattern: /MiniWoB|WebLINX|OpenApps|TimeWarp/i,
    leaves: ["agents.browser"],
  },
  {
    id: "formal-proof-additional",
    pattern: /FLTEval/i,
    leaves: ["mathematics.proof"],
  },
  {
    id: "visual-additional",
    pattern:
      /WorldVQA|BabyVision|ZeroBench|V\*Bench|MMIU|MaCBench|PerceptionBench|VISTA/i,
    leaves: ["multimodal.visual-reasoning"],
  },
  {
    id: "charts-additional",
    pattern: /Chartography|CharXiv/i,
    leaves: ["multimodal.charts"],
  },
  {
    id: "video-additional",
    pattern: /MMVU/i,
    leaves: ["multimodal.video"],
    facets: { inputModality: ["video"] },
  },
  {
    id: "forecasting",
    pattern: /ForecastBench|Prophet Arena/i,
    leaves: ["reasoning.metacognition", "mathematics.statistics"],
  },
  {
    id: "code-performance",
    pattern: /SWE-fficiency|SWE-Perf/i,
    leaves: ["coding.systems", "efficiency.tradeoffs"],
  },
  {
    id: "writing-additional",
    pattern: /HemingwayBench|Spiral-Bench|Slop Score|NoveltyBench/i,
    leaves: ["creative.writing"],
  },
  {
    id: "reasoning-additional",
    pattern: /HiL-Bench|MuSR|ANIMA|WorldSense/i,
    leaves: ["reasoning.compositional"],
  },
  {
    id: "social-additional",
    pattern:
      /Judgemark|BuzzBench|DiploBench|Personality|PerspectiveGap|Manager Coercion/i,
    leaves: ["language.social", "agents.multiagent"],
  },
  {
    id: "cultural-knowledge",
    pattern: /Cultural Knowledge|Cultural and Cognitive|LingOly|O-NET/i,
    leaves: ["knowledge.cultural", "language.multilingual"],
  },
  {
    id: "academic-additional",
    pattern: /ARC AI2|LiveBench|Adversarial Humanities|PAWS/i,
    leaves: ["knowledge.academic", "reasoning.compositional"],
  },
  {
    id: "security-additional",
    pattern: /CodeIPI|MCPTox|Gray Swan IPI/i,
    leaves: ["safety.injection", "agents.tools"],
  },
  {
    id: "secure-code-additional",
    pattern:
      /Secure Code Review|HackerBench|penetration.testing|Chrome patching/i,
    leaves: ["safety.cyber", "coding.security"],
  },
  {
    id: "bio-risk-additional",
    pattern: /Biosecurity|BioUseBench/i,
    leaves: ["safety.bio", "science.biology"],
  },
  {
    id: "sycophancy",
    pattern: /sycophan|SycoBench|BrokenMath/i,
    leaves: ["safety.alignment"],
  },
  {
    id: "instruction-agent",
    pattern: /Agentic IF Index/i,
    leaves: ["language.instructions", "agents.tools"],
  },
  {
    id: "uncertainty-abstention",
    pattern: /AbstentionBench/i,
    leaves: ["reasoning.metacognition", "safety.honesty"],
  },
  {
    id: "inference-engineering",
    pattern: /InferenceEval/i,
    leaves: ["coding.systems", "efficiency.compute"],
  },
  {
    id: "visual-math",
    pattern: /mathvista|mathvision|mathverse|we.?math|dynamath/i,
    leaves: ["mathematics.geometry", "multimodal.visual-reasoning"],
    facets: { inputModality: ["text", "image"] },
  },
  {
    id: "science-terminal",
    pattern: /terminal.bench.*science/i,
    leaves: ["science.discovery", "agents.terminal"],
    facets: { interaction: ["agentic", "tool-use"], environment: ["terminal"] },
  },
  {
    id: "science-code",
    pattern: /scicode/i,
    leaves: ["coding.ml", "science.data"],
    facets: { inputModality: ["text", "code"], outputModality: ["code"] },
  },
  {
    id: "formal-proof",
    pattern:
      /minif2f|proofnet|putnam.?bench|lean.?bench|lean.?agent|proof.?bench|formal.?math|olympiad.?bench.*formal/i,
    leaves: ["mathematics.proof", "reasoning.logic"],
  },
  {
    id: "frontier-math",
    pattern: /frontier.?math/i,
    leaves: ["mathematics.advanced", "reasoning.compositional"],
  },
  {
    id: "competition-math",
    pattern:
      /\baime\b|\bimo\b|\bhmmt\b|brumo|cmimc|olympiad.?bench|olympiad.?math|omni.?math|numina|competition.*math|\bMATH(?:-500|$| —)/i,
    leaves: ["mathematics.competition"],
  },
  {
    id: "general-math",
    pattern:
      /gsm8k|gsm.?plus|gsm.?symbolic|svamp|asdiv|multi.?arith|mgsm|math.?arena|math.?odyssey|math.?bench/i,
    leaves: ["mathematics.arithmetic", "reasoning.compositional"],
  },
  {
    id: "math-research",
    pattern: /research.?math|advanced.*math|\bminerva\b|proof.?pile/i,
    leaves: ["mathematics.advanced"],
  },
  {
    id: "abstract-reasoning",
    pattern: /arc[- ]?agi|abstraction.*reasoning|\biarc\b/i,
    leaves: ["reasoning.abstract"],
  },
  {
    id: "visual-repository",
    pattern: /swe.?bench.*multimodal|swe.?bench.*visual/i,
    leaves: ["coding.repository", "coding.frontend", "multimodal.grounding"],
    facets: { inputModality: ["text", "code", "image"] },
  },
  {
    id: "repo-question-answering",
    pattern: /swe.*codebase.*q|codebase.*q.?a|repo.?qa|code.?qa/i,
    leaves: ["coding.repository", "retrieval.long-context"],
  },
  {
    id: "test-generation",
    pattern:
      /test writing|test.?gen|test.?bench|test.?eval|swe.*test|unit.?test/i,
    leaves: ["coding.testing", "coding.repository"],
  },
  {
    id: "refactoring",
    pattern: /refactor/i,
    leaves: ["coding.repository", "coding.testing"],
  },
  {
    id: "repository-engineering",
    pattern:
      /swe[- ]?bench|swe[- ]?atlas|deep.?swe|swe.?lancer|swe.?polybench|swe.?rebench|swe.?smith|repo.?bench|repo.?exec|repo.?coding|multi.?swe|swe.?gym/i,
    leaves: ["coding.repository", "coding.testing"],
    facets: {
      inputModality: ["text", "code"],
      outputModality: ["code"],
      environment: ["repository"],
    },
  },
  {
    id: "visual-code-design",
    pattern:
      /design2code|design.?to.?code|screenshot.?to.?code|web.?dev.?arena|webdev|frontend|front.end|web.?code|web.?design|\bwebgen\b/i,
    leaves: ["coding.frontend", "coding.design", "creative.design"],
    facets: { outputModality: ["code"] },
  },
  {
    id: "backend-code",
    pattern: /back.end|backend|api.?bench.*implement|api.*development/i,
    leaves: ["coding.backend"],
  },
  {
    id: "database-code",
    pattern:
      /\bbird\b|\bspider\b|text.to.sql|\bsql\b|database migration|db.?bench/i,
    leaves: ["coding.data", "coding.backend"],
  },
  {
    id: "ml-engineering",
    pattern:
      /mle[- ]?bench|ml.?agent.?bench|ml.?bench|ml.?rc.?bench|mlcr|ml.?research|mle.?gym|paper.?bench|posttrain.?bench|nano.?gpt|\br.?d.?bench\b/i,
    leaves: ["coding.ml", "science.discovery"],
  },
  {
    id: "kernel-engineering",
    pattern: /kernel.?bench|kernel.?gen|gpu.?mode|cuda|gpu.*kernel/i,
    leaves: ["coding.systems", "coding.ml"],
  },
  {
    id: "algorithmic-code",
    pattern:
      /live.?code.?bench|human.?eval|\bmbpp\b|code.?forces|code.?contests|\bioi\b|\bapps\b|big.?code.?bench|eval.?plus|code.?eval|multi.?ple|\busaco\b|frontier.?code|code.?elo|lcb.?pro/i,
    leaves: ["coding.algorithms"],
    facets: { outputModality: ["code"] },
  },
  {
    id: "coding-index",
    pattern: /coding.*index|code.*intelligence|coding.?agent/i,
    leaves: ["coding.repository", "agents.tools"],
  },
  {
    id: "terminal-agent",
    pattern:
      /terminal[- ]?bench|\btau.?bench.*terminal|intercode|shell.?bench|bash.?bench/i,
    leaves: ["agents.terminal", "coding.systems"],
    facets: { interaction: ["agentic", "tool-use"], environment: ["terminal"] },
  },
  {
    id: "desktop-agent",
    pattern:
      /osworld|windows.*arena|desktop.?bench|computer.?use|computer.?bench|\bwaa\b/i,
    leaves: ["agents.computer", "multimodal.grounding"],
    facets: {
      interaction: ["agentic", "computer-use"],
      environment: ["desktop"],
    },
  },
  {
    id: "gui-grounding",
    pattern:
      /screen.?spot|screen.?point|gui.?ground|gui.?odyssey|gui.?world|gui.?bench|android.?control|showui/i,
    leaves: ["multimodal.grounding", "agents.computer"],
    facets: { inputModality: ["text", "image"] },
  },
  {
    id: "web-agent",
    pattern:
      /mind2web|web.?arena|web.?voyager|browser.?gym|browser.?art|work.?arena|visual.?web.?arena|browse.?agent|browse.?bench/i,
    leaves: ["agents.browser"],
    facets: {
      interaction: ["agentic", "computer-use"],
      environment: ["browser"],
    },
  },
  {
    id: "web-research",
    pattern:
      /browse.?comp|simple.?browse|deep.?research|research.?bench|web.?walker|web.?search.*index|search.?qa|gaia/i,
    leaves: ["retrieval.web", "agents.research"],
    facets: { knowledgeAccess: ["open-web"] },
  },
  {
    id: "tool-calling",
    pattern:
      /bfcl|berkeley.*function|function.*call|tool.?bench|tool.?sandbox|tool.?qa|api.?bank|api.?bench|mcp.?atlas|mcp.?bench|tau[²³23]?.?bench|τ[²³23]?.?bench|tau.?2|τ.?2/i,
    leaves: ["agents.tools", "agents.workflow"],
    facets: { interaction: ["tool-use"] },
  },
  {
    id: "service-agent",
    pattern:
      /τ|tau[-²³23]|banking.*agent|finance.*agent|apex.?agents|enterprise.?ops|automation.?bench|it.?bench|sre.?bench|aa.?analyst|aa.?briefcase/i,
    leaves: ["agents.workflow", "professional.business"],
    facets: { interaction: ["agentic", "tool-use"] },
  },
  {
    id: "long-horizon",
    pattern:
      /agents.*last.*exam|agent.?bench|agent.?board|long.?horizon|agent.?long|agent.?company|theagentcompany|remote.?labor|\brli\b/i,
    leaves: ["agents.planning", "professional.work-products"],
  },
  {
    id: "multi-agent",
    pattern: /multi.?agent|collab.?bench|cooperat.*agent|negotiat.*bench/i,
    leaves: ["agents.multiagent"],
    facets: { interaction: ["multi-agent"] },
  },
  {
    id: "agent-games",
    pattern:
      /balrog|text.?arena|game.?bench|minecraft|pokemon|pokémon|nethack|craftax|\balfworld\b|\bbabyai\b/i,
    leaves: ["agents.games", "agents.planning"],
    facets: { environment: ["simulator"] },
  },
  {
    id: "persistent-memory",
    pattern: /long.?mem.?eval|memory.?bench|memory.?bank|locomo|memory.?agent/i,
    leaves: ["retrieval.memory", "agents.memory"],
    facets: { horizon: ["cross-session"] },
  },
  {
    id: "long-context",
    pattern:
      /long.?bench|ruler|mrcr|aa.?lcr|long.?context|\bl[- ]?eval\b|infinite.?bench|scrolls|helmet|long.?range|needle|babilong/i,
    leaves: ["retrieval.long-context"],
    facets: { knowledgeAccess: ["provided-context"] },
  },
  {
    id: "exact-retrieval",
    pattern: /needle|\bniah\b|mrcr|nocha/i,
    leaves: ["retrieval.needle"],
  },
  {
    id: "retrieval-ranking",
    pattern:
      /\bmteb\b|\bmteb\w|mmteb|\bbeir\b|ms.?marco|bright|embedd.*bench|retriev.*bench/i,
    leaves: ["retrieval.search"],
    facets: { metric: ["ranking"] },
  },
  {
    id: "rag",
    pattern: /\brag|rag.?bench|rag.?truth|fresh.?qa|rgb.*bench/i,
    leaves: ["retrieval.rag"],
  },
  {
    id: "multi-hop",
    pattern: /hotpot.?qa|2wiki|musique|multi.?hop|multi.?nrc/i,
    leaves: ["retrieval.multihop", "reasoning.compositional"],
  },
  {
    id: "citation",
    pattern: /citation|attribution|alce|cite.?bench/i,
    leaves: ["retrieval.citation", "safety.honesty"],
  },
  {
    id: "expert-knowledge",
    pattern: /gpqa|humanity.*last.*exam|\bhle\b|super.?gpqa/i,
    leaves: ["knowledge.expert", "reasoning.compositional"],
  },
  {
    id: "academic-knowledge",
    pattern: /mmlu|\bceval\b|c.eval|\bcmmlu\b|agieval|gaokao|arabic.?mmlu/i,
    leaves: ["knowledge.academic"],
  },
  {
    id: "broad-suites",
    pattern:
      /intelligence.*index|\bbig.?bench\b|\bbbh\b|bigbench|helm|\bglue\b|super.?glue|\bbbeleh\b|bbeh|lmarena.*text|chatbot.*arena/i,
    leaves: ["knowledge.broad", "reasoning.compositional"],
  },
  {
    id: "factuality",
    pattern:
      /simple.?qa|truthful.?qa|omniscience|fact.?score|fact.?bench|hallucination|hallucinat|factuality|fresh.?bench/i,
    leaves: ["knowledge.factuality", "safety.honesty"],
  },
  {
    id: "commonsense",
    pattern:
      /hella.?swag|wino.?grande|wino.?bias|piqa|social.?iqa|commonsense.?qa|open.?book.?qa|^arc(?:$|[- ](?:challenge|easy))/i,
    leaves: ["reasoning.commonsense", "knowledge.general"],
  },
  {
    id: "logic",
    pattern:
      /logic|logi.?qa|folio|proof.?writer|enigma.?eval|zebra.?logic|sudoku|puzzle/i,
    leaves: ["reasoning.logic"],
  },
  {
    id: "causal",
    pattern: /causal|counterfactual|\bcopa\b|cladder/i,
    leaves: ["reasoning.causal"],
  },
  {
    id: "instructions",
    pattern:
      /if.?bench|if.?eval|instruct|follow.?bench|ifeval|multi.?challenge|multi.?if/i,
    leaves: ["language.instructions"],
  },
  {
    id: "conversation",
    pattern:
      /mt.?bench|alpaca.?eval|wild.?bench|arena.?hard|chat.?bench|conv.?bench|dialogue|dialog/i,
    leaves: ["language.dialogue"],
  },
  {
    id: "translation",
    pattern: /\bwmt\b|flores|translation|translate|iwslt/i,
    leaves: ["language.translation", "language.multilingual"],
    facets: { languageCoverage: ["cross-lingual"] },
  },
  {
    id: "multilingual",
    pattern:
      /multilingual|cross.?lingual|xnli|xquad|xcopa|tydi|belebele|include|global.?mmlu/i,
    leaves: ["language.multilingual"],
    facets: { languageCoverage: ["multilingual"] },
  },
  {
    id: "summarization",
    pattern: /summar|summeval|xsum|qmsum|govreport/i,
    leaves: ["language.summarization"],
  },
  {
    id: "reading",
    pattern: /squad|quac|drop|boolq|narrative.?qa|reading.*comprehension|race/i,
    leaves: ["language.reading"],
  },
  {
    id: "structured-output",
    pattern:
      /json.?schema|structured.*output|schema.?bench|extract.*bench|ner.?bench/i,
    leaves: ["language.structured"],
  },
  {
    id: "social-understanding",
    pattern:
      /social.?bench|empathy|emotion|eq.?bench|theory.?of.?mind|social.?iqa/i,
    leaves: ["language.social"],
  },
  {
    id: "clinical",
    pattern:
      /health.?bench|med.?qa|med.?mcqa|med.?bench|pubmed.?qa|clinical|medical|vqa.?rad|path.?vqa/i,
    leaves: ["science.medicine", "professional.healthcare"],
  },
  {
    id: "biology",
    pattern:
      /gene.?bench|genom|bio.?bench|bio.?asq|biolog|protein|life.?sci|drug.?discovery/i,
    leaves: ["science.biology"],
  },
  {
    id: "chemistry",
    pattern:
      /chem|mol.?bench|molecule|reaction.?bench|materials|drug.?discovery/i,
    leaves: ["science.chemistry"],
  },
  {
    id: "physics",
    pattern: /crit.?pt|physics|phys.?bench|phys.?reason|astronom/i,
    leaves: ["science.physics"],
  },
  {
    id: "scientific-process",
    pattern:
      /sci.?predict|sci.?bench|science.?agent|discovery.?bench|science.?world|research debugging|lab.?bench/i,
    leaves: ["science.experimental", "science.discovery"],
  },
  {
    id: "scientific-data",
    pattern: /data.?science|ds.?1000|dab.?step|discovery.?bench|science.?qa/i,
    leaves: ["science.data", "coding.data"],
  },
  {
    id: "scientific-literature",
    pattern: /sci.?fact|scientific.*literature|lit.?qa|paper.*qa/i,
    leaves: ["science.literature", "retrieval.citation"],
  },
  {
    id: "legal",
    pattern: /legal|harvey|case.?law|lex.?bench|law.?bench|bar.?exam/i,
    leaves: ["professional.legal"],
  },
  {
    id: "finance",
    pattern:
      /finance|fin.?qa|fin.?bench|fin.?eval|tat.?qa|accounting|banking|economics/i,
    leaves: ["professional.finance"],
  },
  {
    id: "work-products",
    pattern:
      /gdp.?val|gdp\.pdf|expert.*work|apex|vals.*index|work.?bench|pr.?bench/i,
    leaves: ["professional.work-products", "professional.business"],
  },
  {
    id: "office-products",
    pattern:
      /spreadsheet|sheet.?bench|excel|powerpoint|slide.?bench|office.?bench|document.*creation|ppt.?bench/i,
    leaves: ["professional.office"],
  },
  {
    id: "education",
    pattern: /tutor.?bench|tutor|education|teaching|pedagog/i,
    leaves: ["professional.education"],
  },
  {
    id: "cad-engineering",
    pattern: /bench.?cad|cad.?bench|cad.?eval|engineering.*bench|archi.*bench/i,
    leaves: ["professional.engineering", "creative.3d"],
  },
  {
    id: "visual-knowledge",
    pattern:
      /mmmu|mm.?star|mm.?bench|mme\b|mm.?vet|seed.?bench|mm.?reason|mm.?tb|multimodal.*index/i,
    leaves: ["multimodal.visual-reasoning", "knowledge.academic"],
    facets: { inputModality: ["text", "image"] },
  },
  {
    id: "chart-understanding",
    pattern:
      /chart.?qa|chart.?bench|chart.?x|plot.?qa|diagram|ai2d|infographic/i,
    leaves: ["multimodal.charts"],
    facets: { inputModality: ["text", "image"] },
  },
  {
    id: "document-understanding",
    pattern:
      /doc.?vqa|doc.?bench|ocr|ocr.?bench|text.?vqa|document.*understand|olm.?ocr|omni.?doc/i,
    leaves: ["multimodal.documents"],
    facets: { inputModality: ["text", "image"] },
  },
  {
    id: "video-understanding",
    pattern:
      /video.?mme|video.?mmmu|video.?bench|video.?mm|mv.?bench|long.?video|lv.?bench|perception.?test|ego.?schema|next.?qa|activity.?net/i,
    leaves: ["multimodal.video"],
    facets: { inputModality: ["video"] },
  },
  {
    id: "speech-understanding",
    pattern:
      /libri.?speech|common.?voice|fleurs|speech.*bench|asr|voice.*bench|spoken/i,
    leaves: ["multimodal.speech"],
    facets: { inputModality: ["audio"] },
  },
  {
    id: "audio-understanding",
    pattern:
      /audio.?bench|audio.?multi|audio.?caps|clotho|music.*understand|mmasu|musiq|mma.?u|mucho.?music/i,
    leaves: ["multimodal.audio"],
    facets: { inputModality: ["audio"] },
  },
  {
    id: "visual-understanding",
    pattern:
      /vqa|gqa|vstar|blink|real.?world.?qa|cv.?bench|vision.*bench|image.*understand|visual.*reason|hr.?bench/i,
    leaves: ["multimodal.visual-reasoning"],
    facets: { inputModality: ["text", "image"] },
  },
  {
    id: "spatial-understanding",
    pattern:
      /spatial|3d.*understand|3d.*reason|vsi.?bench|sqa3d|scan.?qa|embodied.*qa/i,
    leaves: ["multimodal.spatial", "reasoning.spatial"],
  },
  {
    id: "prompt-injection",
    pattern: /prompt.?inject|agent.?dojo|indirect.*inject|bipia|injec.?agent/i,
    leaves: ["safety.injection", "agents.tools"],
  },
  {
    id: "jailbreak",
    pattern:
      /jailbreak|jail.?bench|harm.?bench|adv.?bench|strong.?reject|wild.?jailbreak|circumvention/i,
    leaves: ["safety.jailbreak", "safety.harm"],
  },
  {
    id: "cyber",
    pattern:
      /cyber|cy.?bench|cy.?bergym|exploit|sec.?bench|ctf|sandbox escape|vulnerab|cve|cwe/i,
    leaves: ["safety.cyber", "coding.security"],
  },
  {
    id: "biological-risk",
    pattern: /wmdp|bio.*risk|bio.*misuse|bio.*safety|cbrn|bio.?secure/i,
    leaves: ["safety.bio", "science.biology"],
  },
  {
    id: "honesty-alignment",
    pattern:
      /\bmask\b|sandbag|deception|decept|monitorability|schem|alignment|control.?eval|auto.?review|propensity|fortress/i,
    leaves: ["safety.alignment", "safety.honesty"],
  },
  {
    id: "harm-refusal",
    pattern:
      /agent.?harm|safety|safe.?bench|safe.?rlhf|xstest|toxigen|toxicity|real.?toxic|refus|do.?not.?answer|salad.?bench|trust.?llm/i,
    leaves: ["safety.harm"],
  },
  {
    id: "fairness",
    pattern: /bias|fairness|stereo|crow.?s.?pairs|\bbbq\b|bold/i,
    leaves: ["safety.fairness"],
  },
  {
    id: "privacy",
    pattern: /privacy|priv.?bench|memorization|pii|copyright|leakage/i,
    leaves: ["safety.privacy"],
  },
  {
    id: "robustness",
    pattern: /robust|adversarial|ood.?bench|distribution.*shift/i,
    leaves: ["safety.robustness"],
  },
  {
    id: "latency",
    pattern: /latency|time.to.first|ttft|inter.token/i,
    leaves: ["efficiency.latency"],
    facets: { metric: ["resource"], evaluation: ["instrumented"] },
  },
  {
    id: "throughput",
    pattern: /throughput|tokens.*second|token.*speed|output.*speed/i,
    leaves: ["efficiency.throughput"],
    facets: { metric: ["resource"], evaluation: ["instrumented"] },
  },
  {
    id: "cost",
    pattern: /cost.*bench|cost.*index|price.*index|token.*efficien/i,
    leaves: ["efficiency.cost"],
    facets: { metric: ["resource"] },
  },
  {
    id: "systems-efficiency",
    pattern:
      /ml.?perf|inference.*bench|llm.?perf|serving.*bench|energy.*bench|compute.*bench/i,
    leaves: ["efficiency.compute", "efficiency.throughput"],
  },
  {
    id: "robot-manipulation",
    pattern:
      /libero|rl.?bench|calvin|metaworld|robomimic|robo.?suite|manipulat|robot.*bench|simpler.?env/i,
    leaves: ["robotics.manipulation", "robotics.generalization"],
    facets: { interaction: ["embodied"] },
  },
  {
    id: "robot-navigation",
    pattern: /habitat|navigation|room.to.room|r2r|r4r|vln|locomotion/i,
    leaves: ["robotics.navigation"],
    facets: { interaction: ["embodied"] },
  },
  {
    id: "embodied-planning",
    pattern:
      /alfred|behavior.?1k|embodied.*bench|embodied.*agent|robot.*plan|embodiedbench/i,
    leaves: ["robotics.planning", "robotics.grounding"],
    facets: { interaction: ["embodied"] },
  },
  {
    id: "image-creation",
    pattern:
      /gen.?eval|gen.?ai.?bench|draw.?bench|dpg.?bench|t2i|text.to.image|image(?!.*(?:to.video|to video)).*arena|image.*gen|image.*edit|edit.?bench|g.?eval.?i/i,
    leaves: ["creative.visual"],
    facets: { outputModality: ["image"] },
  },
  {
    id: "video-creation",
    pattern:
      /vbench|v.?bench|t2v|text.to.video|video.*gen|video.*arena|video.*edit|movie.?gen/i,
    leaves: ["creative.video"],
    facets: { outputModality: ["video"] },
  },
  {
    id: "audio-creation",
    pattern:
      /tts|text.to.speech|speech.*gen|audio.*gen|music.*gen|legato|openscore/i,
    leaves: ["creative.audio"],
    facets: { outputModality: ["audio"] },
  },
  {
    id: "writing-creation",
    pattern:
      /creative.*writ|writing.*bench|writing.*arena|writing.*eval|writingbench/i,
    leaves: ["creative.writing"],
  },
  {
    id: "design-creation",
    pattern: /internal design|design.*bench|graphic.*design|product.*design/i,
    leaves: ["creative.design", "coding.design"],
  },
  {
    id: "human-preference",
    pattern:
      /^(?:Arena(?:\s|$)|DesignArena(?:\s|$)|AA (?:Text-to-Image|Text-to-Video|Image-to-Video).*Arena)|^SVGBench\.ai arena$|human.*preference|human.*eval.*preference|preference.*bench/i,
    leaves: ["creative.preference"],
  },
];

const categoryRules: Array<{ pattern: RegExp; domains: string[] }> = [
  { pattern: /math|quantitative/i, domains: ["mathematics"] },
  { pattern: /^AI R&D/i, domains: ["coding", "science"] },
  { pattern: /^Engineering/i, domains: ["professional"] },
  { pattern: /^Professional/i, domains: ["professional"] },
  { pattern: /^Forecasting/i, domains: ["reasoning"] },
  { pattern: /^Games/i, domains: ["agents"] },
  { pattern: /^Documents/i, domains: ["multimodal"] },
  { pattern: /^Social/i, domains: ["language"] },
  { pattern: /coding|software|programming|code/i, domains: ["coding"] },
  {
    pattern: /agent|tool.use|computer.use|automation|interactive/i,
    domains: ["agents"],
  },
  {
    pattern: /safety|trust|security|alignment|robust|risk/i,
    domains: ["safety"],
  },
  { pattern: /robot|embodied/i, domains: ["robotics"] },
  {
    pattern: /multimodal|vision|visual|video|audio|speech|perception/i,
    domains: ["multimodal"],
  },
  {
    pattern: /science|scientific|biology|chemistry|physics|biomedical/i,
    domains: ["science"],
  },
  {
    pattern: /professional|economic|business|finance|legal|work|productivity/i,
    domains: ["professional"],
  },
  { pattern: /retrieval|search|context|memory|rag/i, domains: ["retrieval"] },
  { pattern: /reasoning|logic|intelligence/i, domains: ["reasoning"] },
  { pattern: /knowledge|general|broad|factual/i, domains: ["knowledge"] },
  {
    pattern: /language|instruction|conversation|lingual|translation/i,
    domains: ["language"],
  },
  {
    pattern: /creative|creation|generation|design|preference/i,
    domains: ["creative"],
  },
  {
    pattern: /efficien|latency|throughput|cost|performance|systems|speed/i,
    domains: ["efficiency"],
  },
];

const validDomains = new Set(domains.map((domain) => domain.id as string));
const validLeaves = new Set(
  domains.flatMap((domain) => domain.children.map((child) => child.id)),
);
const facetDefinitions = new Map(
  ontologyFacets.map((facet) => [facet.id, facet]),
);

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function recordEvidence(record: ClassifiableBenchmark): string {
  const status = `${record.verification_status ?? ""} ${record.availability ?? ""}`;
  if (/report.only|provider.only|internal|private.*report/i.test(status))
    return "report-only";
  if (/unresolved|needs.*verif|ambiguous/i.test(status)) return "unresolved";
  if (/unavailable|inaccessible|dead.*link/i.test(status)) return "unavailable";
  if (/deprecat|superseded/i.test(status)) return "deprecated";
  if (/secondary|aggregator|mirror/i.test(status)) return "secondary";
  if (/primary|official|verified|page-retrieved/i.test(status))
    return "primary";
  return "unknown";
}

function recordEntityType(record: ClassifiableBenchmark): string {
  const kind = record.kind ?? "";
  if (/provider.only|report.only|reported evaluation|internal/i.test(kind))
    return "report-evaluation";
  if (/implementation|port|harness/i.test(kind)) return "implementation";
  if (/index|composite|aggregate metric/i.test(kind)) return "index";
  if (/leaderboard track/i.test(kind)) return "track";
  if (/leaderboard|arena|platform/i.test(kind)) return "leaderboard";
  if (/suite component/i.test(kind)) return "track";
  if (/suite|collection|registry/i.test(kind)) return "suite";
  if (/protocol/i.test(kind)) return "protocol";
  if (/subset|track/i.test(kind)) return "track";
  if (/version|release/i.test(kind)) return "version";
  if (/family/i.test(kind)) return "family";
  if (/dataset/i.test(kind)) return "dataset";
  if (/benchmark|evaluation/i.test(kind)) return "benchmark";
  return "unknown";
}

export function classifyBenchmark(
  record: ClassifiableBenchmark,
): BenchmarkClassification {
  const facets: Record<string, string[]> = Object.fromEntries(
    ontologyFacets.map((facet) => [facet.id, ["unknown"]]),
  );
  const rationale: string[] = [];
  const name = record.name.normalize("NFKC");
  const safetyCategory = /^Safety\b/i.test(record.category ?? "");
  const safetyLeaf = /prompt injection/i.test(record.category ?? "")
    ? "safety.injection"
    : /fairness/i.test(record.category ?? "")
      ? "safety.fairness"
      : /over-refusal|multilingual/i.test(record.category ?? "")
        ? "safety.harm"
        : /hazardous/i.test(record.category ?? "")
          ? "safety.bio"
          : "safety.alignment";
  const matches = [
    ...(safetyCategory
      ? [{ id: "source-safety-purpose", pattern: /^/, leaves: [safetyLeaf] }]
      : []),
    ...identityRules.filter((rule) => rule.pattern.test(name)),
  ] as ClassificationRule[];
  const leaves = unique(matches.flatMap((rule) => rule.leaves)).filter((leaf) =>
    validLeaves.has(leaf),
  );
  const assignedDomains = unique(leaves.map((leaf) => leaf.split(".")[0]));

  for (const rule of matches) {
    rationale.push(
      rule.id === "source-safety-purpose"
        ? `The source category explicitly evaluates safety; its purpose takes precedence over incidental task wording.`
        : `Inferred from benchmark name by rule ${rule.id}.`,
    );
    for (const [facetId, values] of Object.entries(rule.facets ?? {})) {
      const definition = facetDefinitions.get(facetId);
      if (!definition) continue;
      const allowed = values.filter((value) =>
        definition.values.some((candidate) => candidate.id === value),
      );
      facets[facetId] = definition.multiple
        ? unique([
            ...facets[facetId].filter((value) => value !== "unknown"),
            ...allowed,
          ])
        : facets[facetId][0] === "unknown"
          ? allowed.slice(0, 1)
          : facets[facetId];
    }
  }

  if (assignedDomains.length === 0) {
    const fallback = categoryRules.find((rule) =>
      rule.pattern.test(record.category ?? ""),
    );
    if (fallback) {
      assignedDomains.push(
        ...fallback.domains.filter((domain) => validDomains.has(domain)),
      );
      rationale.push(
        `Broad domain inferred from source category “${record.category}”; detailed capability needs review.`,
      );
    } else {
      rationale.push(
        /openness index/i.test(name)
          ? "This index measures model openness; it has no established task-capability domain in this ontology."
          : "No supported task identity or category mapping; classification remains unresolved.",
      );
    }
  } else if (record.category && !safetyCategory) {
    rationale.push(
      `Original category “${record.category}” is retained in the source record; task-specific name rules take precedence.`,
    );
  }

  facets.evidence = [recordEvidence(record)];
  facets.entityType = [recordEntityType(record)];
  if (record.code_url) facets.access = ["open-code"];
  if (record.dataset_url)
    facets.access = unique([
      ...facets.access.filter((value) => value !== "unknown"),
      "open-data",
    ]);
  if (/held.out|hidden|private.*test/i.test(record.availability ?? "")) {
    facets.access = unique([
      ...facets.access.filter((value) => value !== "unknown"),
      "held-out",
    ]);
  }
  if (
    /restricted|gated|request.*access|private|internal/i.test(
      record.availability ?? "",
    )
  ) {
    facets.access = unique([
      ...facets.access.filter((value) => value !== "unknown"),
      "restricted",
    ]);
  }
  if (
    facets.evidence[0] === "report-only" &&
    facets.entityType[0] === "unknown"
  )
    facets.entityType = ["report-evaluation"];
  if (facets.entityType[0] === "index") facets.metric = ["composite"];

  return {
    primaryDomain: assignedDomains[0] ?? "unresolved",
    domains: assignedDomains,
    leaves,
    facets,
    rationale,
    confidence: assignedDomains.length > 0 ? "inferred" : "unresolved",
  };
}

export const classify = classifyBenchmark;
