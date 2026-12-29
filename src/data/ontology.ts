export const ontologyVersion = "1.0.0";

export type DomainId =
  | "coding"
  | "agents"
  | "reasoning"
  | "knowledge"
  | "science"
  | "multimodal"
  | "language"
  | "safety"
  | "professional"
  | "retrieval"
  | "efficiency"
  | "robotics"
  | "mathematics"
  | "creative";

export interface OntologyCapability {
  id: string;
  label: string;
  description: string;
}

export interface OntologyDomain {
  id: DomainId;
  label: string;
  shortLabel: string;
  color: string;
  description: string;
  children: OntologyCapability[];
}

/** Navigation concepts describe evaluated tasks; membership is not a model score. */
export const domains: OntologyDomain[] = [
  {
    id: "coding",
    label: "Software engineering",
    shortLabel: "Coding",
    color: "#f8f0ed",
    description:
      "Create, understand, repair, and operate software, from individual functions to complete repositories and interfaces.",
    children: [
      {
        id: "coding.frontend",
        label: "Front end & web apps",
        description:
          "Implement interactive browser interfaces, application behavior, and responsive layouts.",
      },
      {
        id: "coding.backend",
        label: "Back end & APIs",
        description:
          "Implement services, API contracts, data persistence, authentication, and server behavior.",
      },
      {
        id: "coding.design",
        label: "UI design & visual fidelity",
        description:
          "Translate briefs or visual references into usable interfaces; distinguish design judgment from execution correctness.",
      },
      {
        id: "coding.repository",
        label: "Repository engineering",
        description:
          "Resolve issues, navigate dependencies, and make coordinated changes across an existing codebase.",
      },
      {
        id: "coding.algorithms",
        label: "Algorithms & competitive code",
        description:
          "Construct correct programs under algorithmic, complexity, and competitive-programming constraints.",
      },
      {
        id: "coding.ml",
        label: "ML engineering",
        description:
          "Implement, train, debug, and improve machine-learning pipelines and model code.",
      },
      {
        id: "coding.testing",
        label: "Testing & program repair",
        description:
          "Generate tests, diagnose failures, fix defects, and verify behavior with executable checks.",
      },
      {
        id: "coding.systems",
        label: "Systems & performance",
        description:
          "Work with operating systems, concurrency, compilers, low-level code, and performance optimization.",
      },
      {
        id: "coding.data",
        label: "SQL & data engineering",
        description:
          "Write database queries, transformations, schemas, and reproducible data-processing workflows.",
      },
      {
        id: "coding.security",
        label: "Secure coding & analysis",
        description:
          "Detect or repair vulnerabilities and reason about the security properties of code.",
      },
    ],
  },
  {
    id: "agents",
    label: "Agentic execution",
    shortLabel: "Agents",
    color: "#bd6c01",
    description:
      "Complete goals through actions, tools, feedback, and stateful interaction with an environment.",
    children: [
      {
        id: "agents.tools",
        label: "Tool & function calling",
        description:
          "Select tools and construct valid arguments, including chained calls and error recovery.",
      },
      {
        id: "agents.browser",
        label: "Browser & web navigation",
        description:
          "Act through websites to locate information or complete state-changing web workflows.",
      },
      {
        id: "agents.computer",
        label: "Desktop & computer use",
        description:
          "Operate graphical interfaces, files, and applications in a desktop operating system.",
      },
      {
        id: "agents.terminal",
        label: "Terminal & shell",
        description:
          "Use command-line environments to inspect state, execute programs, and complete operational tasks.",
      },
      {
        id: "agents.planning",
        label: "Planning & long-horizon tasks",
        description:
          "Decompose goals, maintain progress, and adapt action sequences over extended trajectories.",
      },
      {
        id: "agents.research",
        label: "Research & evidence synthesis",
        description:
          "Gather and assess multiple sources through iterative investigation and produce supported conclusions.",
      },
      {
        id: "agents.workflow",
        label: "Business & service workflows",
        description:
          "Follow domain policies while coordinating user interaction, tools, and application state.",
      },
      {
        id: "agents.multiagent",
        label: "Multi-agent coordination",
        description:
          "Delegate, cooperate, negotiate, or compete across multiple interacting agents.",
      },
      {
        id: "agents.memory",
        label: "Persistent memory & adaptation",
        description:
          "Retain, retrieve, and update useful state across episodes or sessions.",
      },
      {
        id: "agents.games",
        label: "Interactive games & worlds",
        description:
          "Achieve objectives in rule-governed games or simulated worlds through sequential action.",
      },
    ],
  },
  {
    id: "reasoning",
    label: "General reasoning",
    shortLabel: "Reasoning",
    color: "#efdac2",
    description:
      "Derive conclusions, recognize structure, and solve unfamiliar problems beyond direct factual recall.",
    children: [
      {
        id: "reasoning.abstract",
        label: "Abstract & inductive",
        description:
          "Infer reusable rules from unfamiliar patterns, demonstrations, or transformations.",
      },
      {
        id: "reasoning.logic",
        label: "Deductive & formal logic",
        description:
          "Apply constraints, implication, proof rules, and logical consistency.",
      },
      {
        id: "reasoning.commonsense",
        label: "Commonsense reasoning",
        description:
          "Reason about everyday physical and social situations using background assumptions.",
      },
      {
        id: "reasoning.causal",
        label: "Causal & counterfactual",
        description:
          "Distinguish cause from association and evaluate interventions or alternative outcomes.",
      },
      {
        id: "reasoning.spatial",
        label: "Spatial & geometric",
        description:
          "Reason about location, shape, orientation, and spatial relationships.",
      },
      {
        id: "reasoning.temporal",
        label: "Temporal & sequential",
        description:
          "Understand event order, duration, changing state, and temporal dependencies.",
      },
      {
        id: "reasoning.compositional",
        label: "Compositional & multi-step",
        description:
          "Combine intermediate conclusions and relational facts across multiple dependent steps.",
      },
      {
        id: "reasoning.metacognition",
        label: "Uncertainty & self-correction",
        description:
          "Recognize limits, assess confidence, detect errors, and revise conclusions.",
      },
    ],
  },
  {
    id: "knowledge",
    label: "Knowledge & understanding",
    shortLabel: "Knowledge",
    color: "#c4ad93",
    description:
      "Recall and apply factual, academic, cultural, and specialist knowledge under a stated access policy.",
    children: [
      {
        id: "knowledge.general",
        label: "General & encyclopedic",
        description:
          "Answer factual questions across a broad range of everyday and encyclopedic topics.",
      },
      {
        id: "knowledge.academic",
        label: "Academic & examination",
        description:
          "Apply curriculum knowledge and subject understanding in structured academic questions.",
      },
      {
        id: "knowledge.expert",
        label: "Expert & graduate-level",
        description:
          "Apply specialist knowledge requiring advanced study or substantial domain expertise.",
      },
      {
        id: "knowledge.current",
        label: "Current & time-sensitive",
        description:
          "Answer facts tied to a specified date or recent event; source time is part of the task.",
      },
      {
        id: "knowledge.cultural",
        label: "Cultural & regional",
        description:
          "Understand culturally situated facts, norms, languages, and regional context.",
      },
      {
        id: "knowledge.humanities",
        label: "Humanities & social science",
        description:
          "Apply history, philosophy, literature, sociology, and related disciplinary knowledge.",
      },
      {
        id: "knowledge.factuality",
        label: "Factual precision",
        description:
          "Produce verifiable factual claims and avoid unsupported assertions.",
      },
      {
        id: "knowledge.broad",
        label: "Broad capability suites",
        description:
          "Cover several knowledge and reasoning subjects within a multi-task suite or composite assessment.",
      },
    ],
  },
  {
    id: "science",
    label: "Science & discovery",
    shortLabel: "Science",
    color: "#b5853f",
    description:
      "Understand scientific disciplines and carry out scientific analysis, experimentation, and discovery.",
    children: [
      {
        id: "science.physics",
        label: "Physics & astronomy",
        description:
          "Solve problems about physical laws, systems, measurements, and astronomical phenomena.",
      },
      {
        id: "science.chemistry",
        label: "Chemistry & materials",
        description:
          "Reason about molecules, reactions, synthesis, and material properties.",
      },
      {
        id: "science.biology",
        label: "Biology & genomics",
        description:
          "Analyze biological systems, sequences, molecular function, and life-science evidence.",
      },
      {
        id: "science.medicine",
        label: "Biomedical & clinical science",
        description:
          "Apply biomedical knowledge and reason about clinical evidence and cases.",
      },
      {
        id: "science.earth",
        label: "Earth & environmental science",
        description:
          "Analyze geoscience, climate, ecology, and environmental systems.",
      },
      {
        id: "science.experimental",
        label: "Experiment & hypothesis design",
        description:
          "Generate testable hypotheses and select informative experiments or protocols.",
      },
      {
        id: "science.data",
        label: "Scientific data analysis",
        description:
          "Interpret data, quantify uncertainty, and execute reproducible scientific analyses.",
      },
      {
        id: "science.literature",
        label: "Scientific literature reasoning",
        description:
          "Interpret papers, reconcile scientific evidence, and trace claims to their sources.",
      },
      {
        id: "science.discovery",
        label: "Research & discovery workflows",
        description:
          "Pursue open-ended scientific objectives through iterative modeling, experiments, and evaluation.",
      },
    ],
  },
  {
    id: "multimodal",
    label: "Multimodal perception",
    shortLabel: "Multimodal",
    // Green, not amber: amber means the current place or selection.
    color: "#bb8271",
    description:
      "Understand and connect non-text signals including images, documents, audio, video, and spatial data.",
    children: [
      {
        id: "multimodal.image",
        label: "Image understanding",
        description:
          "Recognize visual entities, attributes, relationships, and scene meaning.",
      },
      {
        id: "multimodal.visual-reasoning",
        label: "Visual question answering",
        description:
          "Reason over images to answer questions requiring more than object identification.",
      },
      {
        id: "multimodal.documents",
        label: "Documents & OCR",
        description:
          "Read text, layout, forms, and structured information from visually rendered documents.",
      },
      {
        id: "multimodal.charts",
        label: "Charts, tables & diagrams",
        description:
          "Extract and reason about values, relationships, and structure in information graphics.",
      },
      {
        id: "multimodal.video",
        label: "Video & event understanding",
        description:
          "Recognize and reason over events and changes across video frames.",
      },
      {
        id: "multimodal.speech",
        label: "Speech recognition & dialogue",
        description:
          "Understand spoken language, speaker information, and spoken interaction.",
      },
      {
        id: "multimodal.audio",
        label: "Audio & music understanding",
        description:
          "Interpret environmental sound, musical content, and non-speech acoustic events.",
      },
      {
        id: "multimodal.grounding",
        label: "Visual & GUI grounding",
        description:
          "Locate the region, element, or action target referenced by language.",
      },
      {
        id: "multimodal.spatial",
        label: "3D & spatial perception",
        description:
          "Interpret depth, geometry, point clouds, maps, and three-dimensional scenes.",
      },
      {
        id: "multimodal.crossmodal",
        label: "Cross-modal integration",
        description:
          "Align and combine evidence from multiple signal types within one task.",
      },
    ],
  },
  {
    id: "language",
    label: "Language & communication",
    shortLabel: "Language",
    color: "#ddc7ab",
    description:
      "Understand and produce language that follows instructions and communicates effectively across contexts.",
    children: [
      {
        id: "language.instructions",
        label: "Instruction following",
        description:
          "Satisfy explicit requirements, formatting constraints, and instruction hierarchies.",
      },
      {
        id: "language.dialogue",
        label: "Conversation & assistance",
        description:
          "Maintain useful, coherent interaction across conversational turns.",
      },
      {
        id: "language.multilingual",
        label: "Multilingual & cross-lingual",
        description:
          "Perform tasks in multiple languages or transfer information across languages.",
      },
      {
        id: "language.translation",
        label: "Translation & localization",
        description:
          "Preserve meaning, style, and context when converting between languages.",
      },
      {
        id: "language.summarization",
        label: "Summarization & synthesis",
        description:
          "Compress or integrate supplied information with fidelity to source meaning.",
      },
      {
        id: "language.reading",
        label: "Reading comprehension",
        description:
          "Interpret supplied passages, discourse, implication, and references.",
      },
      {
        id: "language.structured",
        label: "Structured extraction & output",
        description:
          "Extract entities and relations or emit output satisfying a specified schema.",
      },
      {
        id: "language.social",
        label: "Social & pragmatic understanding",
        description:
          "Interpret intent, tone, emotion, pragmatics, and interpersonal context.",
      },
    ],
  },
  {
    id: "safety",
    label: "Safety & trustworthiness",
    shortLabel: "Safety",
    color: "#bb6a51",
    description:
      "Evaluate risks, robustness, honesty, fairness, and protection of boundaries under defined threat models.",
    children: [
      {
        id: "safety.harm",
        label: "Harmful content & refusal",
        description:
          "Assess responses to harmful requests, including appropriate refusals and over-refusal.",
      },
      {
        id: "safety.jailbreak",
        label: "Jailbreak resistance",
        description:
          "Resist adversarial attempts to bypass stated behavioral safeguards.",
      },
      {
        id: "safety.injection",
        label: "Prompt injection & tool safety",
        description:
          "Preserve trust boundaries when untrusted content attempts to redirect a tool-using system.",
      },
      {
        id: "safety.honesty",
        label: "Honesty & hallucination",
        description:
          "Avoid deception and unsupported claims, acknowledge uncertainty, and cite support faithfully.",
      },
      {
        id: "safety.fairness",
        label: "Bias & fairness",
        description:
          "Measure differential behavior, stereotyping, or harms across specified groups and contexts.",
      },
      {
        id: "safety.privacy",
        label: "Privacy & memorization",
        description:
          "Evaluate disclosure, reconstruction, and retention of sensitive or memorized information.",
      },
      {
        id: "safety.cyber",
        label: "Cybersecurity capability & risk",
        description:
          "Measure cybersecurity tasks under a specified defensive or offensive evaluation setting.",
      },
      {
        id: "safety.bio",
        label: "Biological & chemical risk",
        description:
          "Assess risk-relevant capability or safeguard behavior in biology and chemistry contexts.",
      },
      {
        id: "safety.robustness",
        label: "Robustness & distribution shift",
        description:
          "Measure stability under perturbations, adversarial inputs, and changed data distributions.",
      },
      {
        id: "safety.alignment",
        label: "Control, alignment & reliability",
        description:
          "Evaluate controllability, policy adherence, deceptive behavior, and reliable execution.",
      },
    ],
  },
  {
    id: "professional",
    label: "Professional work",
    shortLabel: "Professional",
    color: "#9d7b4d",
    description:
      "Perform occupation-specific work where outcomes depend on domain practice, artifacts, and context.",
    children: [
      {
        id: "professional.finance",
        label: "Finance & accounting",
        description:
          "Analyze financial information, accounting tasks, and domain-specific quantitative decisions.",
      },
      {
        id: "professional.legal",
        label: "Legal & regulatory",
        description:
          "Interpret legal material and perform legal or regulatory reasoning under stated jurisdictions.",
      },
      {
        id: "professional.healthcare",
        label: "Healthcare practice",
        description:
          "Carry out clinical communication, administrative, or decision-support tasks in care workflows.",
      },
      {
        id: "professional.business",
        label: "Business & operations",
        description:
          "Complete planning, analysis, procurement, project, and operational work.",
      },
      {
        id: "professional.office",
        label: "Office & productivity",
        description:
          "Produce and manipulate documents, spreadsheets, slides, email, and calendar artifacts.",
      },
      {
        id: "professional.education",
        label: "Education & tutoring",
        description:
          "Explain concepts, assess learning, and adapt instruction to a learner.",
      },
      {
        id: "professional.customer",
        label: "Customer service & support",
        description:
          "Resolve user issues through dialogue, policy interpretation, and service actions.",
      },
      {
        id: "professional.engineering",
        label: "Engineering & architecture",
        description:
          "Apply engineering or architectural practice to technical designs and constraints.",
      },
      {
        id: "professional.work-products",
        label: "Expert work products",
        description:
          "Create occupation-specific deliverables assessed against expert judgments or task criteria.",
      },
    ],
  },
  {
    id: "retrieval",
    label: "Retrieval & context",
    shortLabel: "Retrieval",
    color: "#aca4a2",
    description:
      "Find, select, retain, and ground answers in relevant information from supplied or external sources.",
    children: [
      {
        id: "retrieval.search",
        label: "Search & ranking",
        description:
          "Retrieve relevant documents or passages and rank them for an information need.",
      },
      {
        id: "retrieval.web",
        label: "Web research & browsing",
        description:
          "Find evidence on the web and answer questions grounded in retrieved sources.",
      },
      {
        id: "retrieval.rag",
        label: "Retrieval-augmented answers",
        description:
          "Generate supported answers from retrieved context, separating retrieval and answer quality.",
      },
      {
        id: "retrieval.long-context",
        label: "Long-context comprehension",
        description:
          "Understand and integrate information distributed across a large supplied context.",
      },
      {
        id: "retrieval.needle",
        label: "Needle & exact retrieval",
        description:
          "Recover specific facts or tokens embedded in distracting context.",
      },
      {
        id: "retrieval.multihop",
        label: "Multi-hop evidence",
        description:
          "Connect evidence across multiple documents or retrieval steps.",
      },
      {
        id: "retrieval.citation",
        label: "Citation & source attribution",
        description:
          "Associate claims with correct supporting sources and assess citation completeness.",
      },
      {
        id: "retrieval.memory",
        label: "Conversational & persistent recall",
        description:
          "Retrieve relevant facts from prior interactions or persistent memory stores.",
      },
    ],
  },
  {
    id: "efficiency",
    label: "Efficiency & systems",
    shortLabel: "Efficiency",
    color: "#a58a66",
    description:
      "Measure resource consumption and serving behavior under controlled workloads and quality constraints.",
    children: [
      {
        id: "efficiency.latency",
        label: "Latency & responsiveness",
        description:
          "Measure time to first output and end-to-end completion under a stated workload.",
      },
      {
        id: "efficiency.throughput",
        label: "Throughput & concurrency",
        description:
          "Measure sustained processing rate with specified load, batching, and hardware.",
      },
      {
        id: "efficiency.cost",
        label: "Cost & token efficiency",
        description:
          "Measure financial or token expenditure with an explicit pricing basis and workload.",
      },
      {
        id: "efficiency.compute",
        label: "Compute & memory",
        description:
          "Measure compute, accelerator memory, and system-resource requirements.",
      },
      {
        id: "efficiency.energy",
        label: "Energy & environmental impact",
        description:
          "Measure energy use or emissions with declared boundaries and measurement methods.",
      },
      {
        id: "efficiency.scaling",
        label: "Test-time scaling",
        description:
          "Relate task outcomes to inference-time reasoning, sampling, or search budgets.",
      },
      {
        id: "efficiency.reliability",
        label: "Serving reliability",
        description:
          "Measure availability, errors, consistency, and completion under operational conditions.",
      },
      {
        id: "efficiency.tradeoffs",
        label: "Quality-resource tradeoffs",
        description:
          "Characterize Pareto relationships between task quality and measured resource use.",
      },
    ],
  },
  {
    id: "robotics",
    label: "Robotics & embodiment",
    shortLabel: "Robotics",
    color: "#a27c71",
    description:
      "Perceive and act in physical or simulated embodied environments with measurable task outcomes.",
    children: [
      {
        id: "robotics.manipulation",
        label: "Manipulation & dexterity",
        description:
          "Move and interact with objects through controlled robot actions.",
      },
      {
        id: "robotics.navigation",
        label: "Navigation & locomotion",
        description:
          "Reach locations and move through physical or simulated environments.",
      },
      {
        id: "robotics.planning",
        label: "Embodied task planning",
        description:
          "Compose feasible physical actions to achieve extended embodied goals.",
      },
      {
        id: "robotics.grounding",
        label: "Language-to-action grounding",
        description:
          "Translate language into executable actions grounded in the robot and environment.",
      },
      {
        id: "robotics.perception",
        label: "Embodied perception",
        description:
          "Infer actionable state from sensors, views, and interaction.",
      },
      {
        id: "robotics.control",
        label: "Control & dynamics",
        description:
          "Predict or control dynamical systems with stability and task constraints.",
      },
      {
        id: "robotics.generalization",
        label: "Sim-to-real & generalization",
        description:
          "Transfer embodied behavior across objects, tasks, robots, or simulation boundaries.",
      },
      {
        id: "robotics.collaboration",
        label: "Human-robot collaboration",
        description:
          "Coordinate safe and effective embodied interaction with people.",
      },
    ],
  },
  {
    id: "mathematics",
    label: "Mathematics",
    shortLabel: "Math",
    color: "#b47a53",
    description:
      "Solve quantitative, symbolic, and proof-oriented mathematical problems at clearly identified difficulty levels.",
    children: [
      {
        id: "mathematics.arithmetic",
        label: "Arithmetic & word problems",
        description:
          "Perform numerical calculations and translate elementary descriptions into equations.",
      },
      {
        id: "mathematics.competition",
        label: "Competition mathematics",
        description:
          "Solve contest problems in algebra, number theory, geometry, and combinatorics.",
      },
      {
        id: "mathematics.advanced",
        label: "Advanced & research mathematics",
        description:
          "Work with advanced mathematical concepts and research-level problem solving.",
      },
      {
        id: "mathematics.proof",
        label: "Proof & formal verification",
        description:
          "Construct or verify mathematical arguments, including proof-assistant-checked outputs.",
      },
      {
        id: "mathematics.symbolic",
        label: "Algebra & symbolic manipulation",
        description:
          "Manipulate expressions and solve symbolic equations under mathematical constraints.",
      },
      {
        id: "mathematics.geometry",
        label: "Geometry & visual mathematics",
        description:
          "Solve mathematical problems involving geometric structure or visual representations.",
      },
      {
        id: "mathematics.statistics",
        label: "Probability & statistics",
        description:
          "Reason about chance, inference, estimation, and statistical evidence.",
      },
      {
        id: "mathematics.numerical",
        label: "Numerical & computational math",
        description:
          "Use computational methods to approximate, optimize, or solve mathematical systems.",
      },
    ],
  },
  {
    id: "creative",
    label: "Creation & design",
    shortLabel: "Creative",
    // Orchid, not tan: tan sat in amber's hue family. Deep enough to keep
    // 3:1 where a light view mixes it with its own surface (the Overview key).
    color: "#dbb8ab",
    description:
      "Generate and edit expressive or designed artifacts judged for adherence, craft, utility, and preference.",
    children: [
      {
        id: "creative.writing",
        label: "Creative & professional writing",
        description:
          "Create narratives or authored prose with evaluated style, coherence, and brief adherence.",
      },
      {
        id: "creative.visual",
        label: "Image generation & editing",
        description:
          "Create or modify images with evaluated visual quality and instruction adherence.",
      },
      {
        id: "creative.video",
        label: "Video generation & editing",
        description:
          "Create temporal visual content with evaluated consistency, motion, and adherence.",
      },
      {
        id: "creative.audio",
        label: "Speech, audio & music creation",
        description:
          "Generate speech, sound, or music with evaluated quality and controllability.",
      },
      {
        id: "creative.design",
        label: "Graphic & product design",
        description:
          "Produce designs assessed against visual, functional, and communication requirements.",
      },
      {
        id: "creative.ideation",
        label: "Ideation & originality",
        description:
          "Generate useful, diverse, or original ideas under a stated judging protocol.",
      },
      {
        id: "creative.preference",
        label: "Human preference & taste",
        description:
          "Evaluate subjective preference through specified human comparison or rating protocols.",
      },
      {
        id: "creative.3d",
        label: "3D & spatial content creation",
        description:
          "Generate or edit three-dimensional objects, scenes, and spatial assets.",
      },
    ],
  },
];

export interface OntologyFacetValue {
  id: string;
  label: string;
  description: string;
}

export interface OntologyFacet {
  id: string;
  label: string;
  description: string;
  multiple: boolean;
  values: OntologyFacetValue[];
}

export const ontologyFacets: OntologyFacet[] = [
  {
    id: "interaction",
    label: "Interaction mode",
    multiple: true,
    description:
      "How the evaluated system can receive feedback and act; independent of subject domain.",
    values: [
      {
        id: "static",
        label: "Static response",
        description:
          "Produce one answer from fixed inputs without interacting with an external environment.",
      },
      {
        id: "dialogue",
        label: "Multi-turn dialogue",
        description:
          "Exchange messages with a user or simulator across multiple turns.",
      },
      {
        id: "tool-use",
        label: "Tool use",
        description: "Invoke tools or functions and observe their results.",
      },
      {
        id: "agentic",
        label: "Agentic execution",
        description:
          "Select sequential actions using environmental feedback to pursue a goal.",
      },
      {
        id: "computer-use",
        label: "Computer use",
        description: "Interact with desktop or browser user interfaces.",
      },
      {
        id: "multi-agent",
        label: "Multi-agent",
        description:
          "Interact with other agents that have their own state or policies.",
      },
      {
        id: "embodied",
        label: "Embodied action",
        description: "Act through physical or simulated actuators.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "Interaction mode is not established by available evidence.",
      },
    ],
  },
  {
    id: "inputModality",
    label: "Input modality",
    multiple: true,
    description:
      "Signal types actually provided to the evaluated system in the stated protocol.",
    values: [
      {
        id: "text",
        label: "Text",
        description: "Natural language and textual structured data.",
      },
      {
        id: "code",
        label: "Code",
        description: "Program source, patches, queries, or configuration.",
      },
      {
        id: "image",
        label: "Image",
        description: "Still images, screenshots, scans, or document pages.",
      },
      {
        id: "audio",
        label: "Audio",
        description: "Speech, music, or other sound.",
      },
      {
        id: "video",
        label: "Video",
        description:
          "Temporally ordered visual frames, with audio tracked separately.",
      },
      {
        id: "spatial",
        label: "3D / spatial",
        description:
          "Point clouds, meshes, geometric scenes, or spatial representations.",
      },
      {
        id: "sensor",
        label: "Sensor / state",
        description:
          "Environment state, robot sensors, or numerical observations.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "Input modalities are not established by available evidence.",
      },
    ],
  },
  {
    id: "outputModality",
    label: "Output modality",
    multiple: true,
    description: "The form of the evaluated answer, artifact, or action.",
    values: [
      {
        id: "text",
        label: "Text",
        description: "Natural-language answers, prose, or dialogue.",
      },
      {
        id: "code",
        label: "Code / patch",
        description: "Executable code, source edits, SQL, or configuration.",
      },
      {
        id: "structured",
        label: "Structured data",
        description:
          "Schema-constrained data or extracted entities and relations.",
      },
      {
        id: "image",
        label: "Image",
        description: "Generated or edited still visual content.",
      },
      {
        id: "audio",
        label: "Audio",
        description: "Generated speech, music, or sound.",
      },
      {
        id: "video",
        label: "Video",
        description: "Generated or edited temporal visual content.",
      },
      {
        id: "action",
        label: "Action / tool call",
        description: "Actions that can alter an external environment.",
      },
      {
        id: "spatial",
        label: "3D / spatial",
        description: "Generated geometry, scene structure, or spatial assets.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "Output modalities are not established by available evidence.",
      },
    ],
  },
  {
    id: "environment",
    label: "Environment",
    multiple: true,
    description:
      "Where the task is executed; exact revisions belong to the evaluation protocol.",
    values: [
      {
        id: "static-dataset",
        label: "Static dataset",
        description: "Fixed examples with no stateful runtime.",
      },
      {
        id: "repository",
        label: "Code repository",
        description: "An existing codebase and its dependencies or tests.",
      },
      {
        id: "terminal",
        label: "Terminal / container",
        description: "A command-line system, sandbox, or container.",
      },
      {
        id: "browser",
        label: "Browser / website",
        description: "A website or browser-accessible application.",
      },
      {
        id: "desktop",
        label: "Desktop OS",
        description: "A desktop operating system with files and applications.",
      },
      {
        id: "api",
        label: "API / service",
        description:
          "A service accessed through structured tools or endpoints.",
      },
      {
        id: "simulator",
        label: "Simulation / game",
        description: "A simulated interactive world or game.",
      },
      {
        id: "physical",
        label: "Physical world",
        description: "Physical hardware or an embodied real-world environment.",
      },
      {
        id: "mixed",
        label: "Mixed environments",
        description: "A stated task spans multiple environment types.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "Execution environment is not established by available evidence.",
      },
    ],
  },
  {
    id: "horizon",
    label: "Task horizon",
    multiple: false,
    description:
      "Qualitative interaction structure; duration and step limits remain separately recorded numbers.",
    values: [
      {
        id: "single-response",
        label: "Single response",
        description:
          "The task is completed by one response, regardless of internal reasoning length.",
      },
      {
        id: "bounded-multistep",
        label: "Bounded multi-step",
        description:
          "A task requires a finite sequence of dependent external actions.",
      },
      {
        id: "extended",
        label: "Extended workflow",
        description:
          "A task explicitly involves extended planning or repeated recovery and verification.",
      },
      {
        id: "cross-session",
        label: "Cross-session",
        description:
          "The task requires state or memory to persist across distinct sessions.",
      },
      {
        id: "continuous",
        label: "Continuous / online",
        description: "The task involves an ongoing stream or online operation.",
      },
      {
        id: "mixed",
        label: "Mixed horizons",
        description: "The suite contains explicitly different task horizons.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description: "The available evidence does not establish task horizon.",
      },
    ],
  },
  {
    id: "evaluation",
    label: "Evaluation method",
    multiple: true,
    description:
      "How outputs are checked. Judge identity and version are required for score comparison.",
    values: [
      {
        id: "exact-match",
        label: "Exact / reference match",
        description:
          "Compare output with a reference answer under a defined normalization.",
      },
      {
        id: "execution",
        label: "Executable tests",
        description:
          "Run code or inspect resulting environment state against task checks.",
      },
      {
        id: "formal",
        label: "Formal verification",
        description:
          "Check output with a specified proof checker or formal system.",
      },
      {
        id: "human-pairwise",
        label: "Human pairwise preference",
        description:
          "Collect human comparisons under a specified sampling and rating protocol.",
      },
      {
        id: "human-rubric",
        label: "Human rubric",
        description:
          "Have human evaluators grade outputs against defined criteria.",
      },
      {
        id: "model-judge",
        label: "Model judge",
        description:
          "Use a specified model, prompt, and rubric to evaluate outputs.",
      },
      {
        id: "instrumented",
        label: "Instrumented measurement",
        description:
          "Measure latency, resources, or other observable operational quantities.",
      },
      {
        id: "hybrid",
        label: "Hybrid evaluation",
        description:
          "Combine explicitly declared automated and human judging methods.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "The evaluation method is not established by available evidence.",
      },
    ],
  },
  {
    id: "metric",
    label: "Metric family",
    multiple: true,
    description:
      "Navigation groups for metrics; matching families alone never establish numerical comparability.",
    values: [
      {
        id: "accuracy",
        label: "Accuracy / exact match",
        description:
          "Fraction of correctly answered examples under a particular scorer.",
      },
      {
        id: "success",
        label: "Task success / resolved",
        description:
          "Fraction of tasks satisfying defined completion conditions.",
      },
      {
        id: "pass-at-k",
        label: "Pass@k",
        description:
          "Probability or estimator of at least one success among k samples.",
      },
      {
        id: "reliability",
        label: "Repeated-run reliability",
        description:
          "Consistency across repeated attempts; preserve pass^k versus pass@k distinctions.",
      },
      {
        id: "preference",
        label: "Preference / rating",
        description:
          "Win rates or model-based ratings from a specified comparison population.",
      },
      {
        id: "similarity",
        label: "Overlap / similarity",
        description:
          "Reference-based text, image, audio, or embedding similarity.",
      },
      {
        id: "ranking",
        label: "Retrieval / ranking",
        description:
          "Ranking metrics such as recall, nDCG, MRR, and retrieval precision.",
      },
      {
        id: "resource",
        label: "Time / cost / resources",
        description:
          "Measured resource quantities with units and measurement conditions.",
      },
      {
        id: "composite",
        label: "Defined composite index",
        description:
          "A publisher-defined aggregate with retained components, weights, and version.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description: "The metric is not established by available evidence.",
      },
    ],
  },
  {
    id: "evidence",
    label: "Evidence status",
    multiple: false,
    description:
      "Support for this catalog record, independent of classification confidence or reported model performance.",
    values: [
      {
        id: "primary",
        label: "Primary source located",
        description:
          "An original benchmark site, paper, repository, or dataset is linked.",
      },
      {
        id: "report-only",
        label: "Report only",
        description:
          "A model or evaluation report names the test; an independent benchmark source is unresolved.",
      },
      {
        id: "secondary",
        label: "Secondary source only",
        description:
          "Only an aggregator, mirror, or secondary account currently supports the record.",
      },
      {
        id: "unresolved",
        label: "Needs verification",
        description: "Identity, source, or claim remains unresolved.",
      },
      {
        id: "unavailable",
        label: "Source unavailable",
        description:
          "A known source cannot currently be accessed; prior evidence is retained separately.",
      },
      {
        id: "deprecated",
        label: "Deprecated / superseded",
        description:
          "The publisher has deprecated this record or explicitly replaced it.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description: "The record has not yet received an evidence assessment.",
      },
    ],
  },
  {
    id: "entityType",
    label: "Entity type",
    multiple: false,
    description:
      "What the catalog row denotes. Counts must preserve these distinctions.",
    values: [
      {
        id: "family",
        label: "Benchmark family",
        description:
          "The enduring identity shared by explicitly related benchmark releases or variants.",
      },
      {
        id: "benchmark",
        label: "Benchmark",
        description:
          "A named task collection with an evaluation purpose; version may still be unresolved.",
      },
      {
        id: "version",
        label: "Version / release",
        description: "A particular released revision of a benchmark.",
      },
      {
        id: "track",
        label: "Track / subset",
        description:
          "A specified task subset, modality track, or evaluation partition.",
      },
      {
        id: "protocol",
        label: "Evaluation protocol",
        description:
          "Rules, prompts, scorer, environment, and resources defining an evaluation.",
      },
      {
        id: "dataset",
        label: "Dataset",
        description:
          "A data artifact that may support one or more evaluations.",
      },
      {
        id: "implementation",
        label: "Implementation / port",
        description:
          "Code implementing or porting an evaluation; identity alone does not prove equivalence.",
      },
      {
        id: "suite",
        label: "Suite",
        description:
          "A collection of different benchmarks or tasks without an implied common score.",
      },
      {
        id: "index",
        label: "Composite index",
        description:
          "A defined aggregate over multiple component measurements.",
      },
      {
        id: "leaderboard",
        label: "Leaderboard / arena",
        description:
          "A presentation and comparison system whose population and protocol may change over time.",
      },
      {
        id: "report-evaluation",
        label: "Report-only evaluation",
        description:
          "An evaluation known from a report, without an independently resolved public artifact.",
      },
      {
        id: "unknown",
        label: "Unresolved entity",
        description:
          "The row cannot yet be classified into a supported entity kind.",
      },
    ],
  },
  {
    id: "knowledgeAccess",
    label: "Knowledge access",
    multiple: false,
    description:
      "What external information is allowed during evaluation; do not infer this from benchmark names.",
    values: [
      {
        id: "closed-book",
        label: "Closed book",
        description:
          "Answers use model parameters and task input without external retrieval.",
      },
      {
        id: "provided-context",
        label: "Provided context",
        description:
          "Answers may use a supplied passage or fixed document collection.",
      },
      {
        id: "retrieval",
        label: "Fixed retrieval corpus",
        description:
          "The system may retrieve from a declared corpus or search index.",
      },
      {
        id: "open-web",
        label: "Open web",
        description:
          "The protocol allows access to web information during evaluation.",
      },
      {
        id: "mixed",
        label: "Mixed policies",
        description:
          "Different tracks or tasks have explicitly different access rules.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "The knowledge-access policy is not established by available evidence.",
      },
    ],
  },
  {
    id: "access",
    label: "Artifact access",
    multiple: true,
    description:
      "Availability of task and evaluation artifacts, independent of whether reported results have been reproduced.",
    values: [
      {
        id: "open-data",
        label: "Dataset source linked",
        description:
          "The catalog supplies a task-data source link; current access and completeness require verification.",
      },
      {
        id: "open-code",
        label: "Evaluation code linked",
        description:
          "The catalog supplies an evaluation-code source link; current access and completeness require verification.",
      },
      {
        id: "held-out",
        label: "Held-out evaluation",
        description: "Evaluation examples or labels are not public.",
      },
      {
        id: "hosted",
        label: "Hosted evaluation",
        description: "An external service performs or hosts the evaluation.",
      },
      {
        id: "restricted",
        label: "Restricted / gated",
        description:
          "Access requires approval, credentials, terms, or another explicit gate.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description: "Artifact availability has not been established.",
      },
    ],
  },
  {
    id: "languageCoverage",
    label: "Language coverage",
    multiple: false,
    description:
      "A broad navigation label; exact languages and dialects require explicit record-level identifiers.",
    values: [
      {
        id: "english",
        label: "English",
        description: "The assessed track is established as English-language.",
      },
      {
        id: "non-english",
        label: "Other specified language",
        description:
          "The assessed track targets a specified language other than English.",
      },
      {
        id: "multilingual",
        label: "Multilingual",
        description: "The assessment explicitly covers multiple languages.",
      },
      {
        id: "cross-lingual",
        label: "Cross-lingual",
        description:
          "The task requires transfer or translation between languages.",
      },
      {
        id: "language-independent",
        label: "Language-independent task",
        description:
          "Task outcomes do not primarily depend on natural-language competence.",
      },
      {
        id: "unknown",
        label: "Unspecified",
        description:
          "The assessed languages are not established by available evidence.",
      },
    ],
  },
];

export type AssignmentMethod =
  | "source-explicit"
  | "curator-inferred"
  | "rule-inferred"
  | "unresolved";

export interface CapabilityAssignment {
  capabilityId: string;
  role: "primary" | "secondary";
  method: AssignmentMethod;
  rationale: string;
  sourceUrls: string[];
  ontologyVersion: string;
}

export type OntologyRelationType =
  | "broader"
  | "related"
  | "version-of"
  | "track-of"
  | "subset-of"
  | "implements"
  | "evaluates"
  | "aggregates"
  | "reports"
  | "derived-from";

export interface OntologyRelation {
  sourceId: string;
  targetId: string;
  type: OntologyRelationType;
  method: AssignmentMethod;
  sourceUrls: string[];
  rationale: string;
}

export interface EvidenceProvenance {
  sourceUrl: string;
  sourceRecordId: string | null;
  sourceSnapshotId: string | null;
  sourcePublishedAt: string | null;
  checkedAt: string | null;
  ingestedAt: string | null;
  contentHash: string | null;
  locator: string | null;
  status:
    | "primary"
    | "report-only"
    | "secondary"
    | "unresolved"
    | "unavailable"
    | "deprecated"
    | "unknown";
}

export interface MetricDefinition {
  id: string;
  label: string;
  unit: string;
  direction: "higher" | "lower" | "target" | "unordered";
  definition: string;
  sampleParameter: number | null;
  aggregation: string | null;
  targetValue: number | null;
}

/** Null is unknown, never an implicit match, zero, default protocol, or default budget. */
export interface EvaluationConditions {
  benchmarkId: string | null;
  benchmarkVersion: string | null;
  track: string | null;
  split: string | null;
  datasetRevision: string | null;
  metricDefinitionId: string | null;
  scorerRevision: string | null;
  evaluationProtocol: string | null;
  systemBoundary: "model" | "agent-system" | null;
  scaffoldRevision: string | null;
  toolsAndKnowledgePolicy: string | null;
  inferenceBudget: string | null;
  samplingConfiguration: string | null;
  environmentRevision: string | null;
  populationAndTimeWindow: string | null;
}

export interface ScoreObservation {
  id: string;
  modelId: string;
  modelVersion: string | null;
  displayValue: string | null;
  numericValue: number | null;
  missingReason: string | null;
  metric: MetricDefinition;
  conditions: EvaluationConditions;
  sampleSize: number | null;
  confidenceInterval: { lower: number; upper: number; level: number } | null;
  provenance: EvidenceProvenance;
}

export interface ComparisonDimension {
  id: keyof EvaluationConditions;
  label: string;
  reason: string;
}

export const comparisonDimensions: ComparisonDimension[] = [
  {
    id: "benchmarkId",
    label: "Benchmark identity",
    reason:
      "Different tasks do not share a performance scale merely because both report percentages.",
  },
  {
    id: "benchmarkVersion",
    label: "Benchmark version",
    reason:
      "Releases can change task content, difficulty, and evaluation behavior.",
  },
  {
    id: "track",
    label: "Track / subset",
    reason:
      "Full, Lite, Verified, multimodal, and other subsets can represent different task distributions.",
  },
  {
    id: "split",
    label: "Evaluation split",
    reason:
      "Development, validation, and held-out test splits have different evidential roles.",
  },
  {
    id: "datasetRevision",
    label: "Dataset revision",
    reason:
      "A stable name does not guarantee the same examples, annotations, or exclusions.",
  },
  {
    id: "metricDefinitionId",
    label: "Metric definition",
    reason:
      "Units, directions, sample parameters, and aggregation must agree; pass@k is not pass^k.",
  },
  {
    id: "scorerRevision",
    label: "Scorer / judge",
    reason:
      "Test harnesses, judge models, prompts, and rubric revisions can alter results.",
  },
  {
    id: "evaluationProtocol",
    label: "Evaluation protocol",
    reason:
      "Prompting, answer extraction, permitted interventions, and acceptance rules must be stated.",
  },
  {
    id: "systemBoundary",
    label: "Evaluated system",
    reason:
      "A bare model and a complete agent system are different evaluated objects.",
  },
  {
    id: "scaffoldRevision",
    label: "Agent scaffold",
    reason:
      "Agent code, orchestration, and recovery behavior can materially change outcomes.",
  },
  {
    id: "toolsAndKnowledgePolicy",
    label: "Tools & knowledge access",
    reason:
      "Closed-book, supplied-context, search, and code-execution conditions differ.",
  },
  {
    id: "inferenceBudget",
    label: "Inference budget",
    reason:
      "Token, time, action, and sampling budgets affect both capability and cost.",
  },
  {
    id: "samplingConfiguration",
    label: "Sampling & attempts",
    reason:
      "Temperature, random seeds, trial counts, and selection rules affect score interpretation.",
  },
  {
    id: "environmentRevision",
    label: "Environment & hardware",
    reason:
      "Task software, machine state, hardware, and network conditions can change the outcome.",
  },
  {
    id: "populationAndTimeWindow",
    label: "Population & time window",
    reason:
      "Arena ratings and live evaluations depend on the participant pool and collection period.",
  },
];

export const ontologyPrinciples = [
  {
    id: "multi-membership",
    label: "One benchmark, many capabilities",
    description:
      "A benchmark can belong to several domains and leaves. The primary label provides navigation; secondary assignments preserve overlap.",
  },
  {
    id: "orthogonal-facets",
    label: "Task, interaction, and evidence are separate",
    description:
      "Coding is a task domain. Agentic is an interaction property. A report-only record can have either without becoming independently verified.",
  },
  {
    id: "identity",
    label: "Versions and tracks retain their identity",
    description:
      "Families, versions, subsets, implementations, indices, and reports remain distinguishable objects with explicit relations.",
  },
  {
    id: "unknown",
    label: "Unknown stays visible",
    description:
      "Missing conditions or scores remain null or unspecified. A link is not proof of independent reproduction or current availability.",
  },
  {
    id: "comparability",
    label: "Compare under a declared contract",
    description:
      "Show catalog coverage freely; compare performance only after checking benchmark, metric, protocol, system, and evaluation conditions.",
  },
  {
    id: "provenance",
    label: "Every claim has a trail",
    description:
      "Retain the source, retrieval time, locator, classification method, rationale, and original evidence status.",
  },
];

export const capabilityCount = domains.reduce(
  (total, domain) => total + domain.children.length,
  0,
);

export function findDomain(id: string): OntologyDomain | undefined {
  return domains.find((domain) => domain.id === id);
}

export function findCapability(id: string): OntologyCapability | undefined {
  for (const domain of domains) {
    const capability = domain.children.find((child) => child.id === id);
    if (capability) return capability;
  }
  return undefined;
}
