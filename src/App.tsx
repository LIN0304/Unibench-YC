// First, so component stylesheets keep their place in the cascade.
import "./viewStyles";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Atom,
  Bookmark,
  BookOpenText,
  Braces,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Coffee,
  Database,
  Fingerprint,
  GitCompareArrows,
  Globe2,
  House,
  Layers3,
  LayoutDashboard,
  Menu,
  Newspaper,
  Orbit,
  Network,
  Radio,
  Workflow,
  Scan,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Waves,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  atlas,
  benchmarks,
  byId,
  domainCounts,
  domainFor,
  downloadFile,
  emptyFilters,
  evidenceLabels,
  evidenceNames,
  exportCsv,
  exportJson,
  filterBenchmarks,
  leafLabel,
  recordKinds,
  sourceNames,
} from "./lib/catalog";
import type { Filters, Benchmark } from "./lib/catalog";
import {
  capabilityCount,
  domains,
  ontologyFacets,
  ontologyVersion,
} from "./data/ontology";
import {
  CapabilityMap,
  domainColor,
  MiniDomainBars,
} from "./components/CapabilityMap";
import { Inspector } from "./components/Inspector";
import {
  EvidenceView,
  OntologyView,
  SourcesView,
} from "./components/ReferenceViews";
import { ReleaseMatrix } from "./components/ReleaseMatrix";
import { CompareTray } from "./components/CompareTray";
import { formatDay } from "./lib/modelCardLayout";
import { Overview } from "./components/overview/Overview";
import { CommandPalette } from "./components/CommandPalette";
import type { PaletteAction } from "./components/CommandPalette";
import {
  motionMs,
  setMotionSetting,
  useMotionSetting,
  useScrollEdgeFades,
  useScrollProgress,
  useScrollReveal,
  useSlidingIndicator,
  withViewTransition,
} from "./lib/motion";
import type { TransitionDirection } from "./lib/motion";
import { CountValue } from "./components/CountValue";
import { recordResume } from "./lib/resume";
import { chapterForHref, readPulsePlace } from "./lib/pulse";
import { ContinuumFrame } from "./components/home/ContinuumFrame";
import {
  frontierModelById,
  scoreObservations,
  scoreSources,
} from "./lib/modelScores";
import { postBySlug } from "./lib/journal";
import type { FigureDestination } from "./lib/journalFigures";
import releaseRegistry from "../data/frontier/registry.json";
import type { OpenModelCardDetail } from "./components/modelcard/ModelCardLink";
import { identityName } from "./lib/modelCardData";
import { lazyView } from "./components/LazyView";
import { supportNote, supportUrl } from "./lib/support";
import { warmWhenIdle, type ViewLoader } from "./lib/viewLoader";
import {
  CoverageStrip,
  EmptyPanel,
  FrameLine,
  LcdMeter,
  LoadingPanel,
  PixelNumeral,
  SectionRail,
  TargetLock,
  Ticker,
  TitleCursor,
  TraceRow,
  kickScroll,
  useDecode,
  useLongWordGuard,
  useScramble,
  useScrollEngine,
} from "./cosmic";

// Every workspace view but the two landing pages (Overview on /dashboard,
// Pulse studio on /) loads on first use, and all of them warm at idle once
// the dashboard has painted, so their code and data stay out of the entry
// bundle without making the first visit to a view wait (docs/COSMIC.md,
// budgets). A link straight to one fetches its code beside the entry and
// renders it as soon after the page's load event as a view in the entry
// (src/firstPlace.ts lists the same modules by place). Labels match the
// rail's.
const ReviewWorkspace = lazyView("Benchmark intelligence", () =>
  import("./components/reviews/ReviewWorkspace").then((m) => m.ReviewWorkspace),
);
const FrontierLab = lazyView("Frontier lab", () =>
  import("./components/frontier/FrontierLab").then((m) => m.FrontierLab),
);
const LiveSources = lazyView("Fetch & pricing", () =>
  import("./components/live/LiveSources").then((m) => m.LiveSources),
);
const ComparisonView = lazyView("Comparison lab", () =>
  import("./components/ComparisonView").then((m) => m.ComparisonView),
);
const ModelCard = lazyView("Model Card", () =>
  import("./components/modelcard/ModelCard").then((m) => m.ModelCard),
);
const ModelWorkspace = lazyView("Model scores", () =>
  import("./components/models/ModelWorkspace").then((m) => m.ModelWorkspace),
);
const Journal = lazyView("Journal", () =>
  import("./components/journal/Journal").then((m) => m.Journal),
);
const KineticObservatory = lazyView("Observatory", () =>
  import("./components/observatory/KineticObservatory").then((m) => m.default),
);
const EvidenceStrata = lazyView("Observatory", () =>
  import("./components/observatory/EvidenceStrata").then(
    (m) => m.EvidenceStrata,
  ),
);
const AgentMonitor = lazyView("Agent monitor", () =>
  import("./components/monitor/AgentMonitor").then((m) => m.default),
);
// The lazy views each place renders, in the order they warm (the places the
// Overview links to most come first).
const placeCode: Partial<Record<View, { loader: ViewLoader<unknown> }[]>> = {
  model: [ModelCard],
  models: [ModelWorkspace],
  journal: [Journal],
  frontier: [FrontierLab],
  compare: [ComparisonView],
  reviews: [ReviewWorkspace],
  live: [LiveSources],
  observatory: [KineticObservatory, EvidenceStrata],
  monitor: [AgentMonitor],
};
/**
 * Resolves once every lazy view a place renders has its code, or is
 * undefined when it already has. A navigation commits only then, so the
 * view arrives in the same commit as its place, exactly as with a static
 * import: the scroll reveals, sliding indicators and edge fades that App
 * runs on each new place find the view's blocks, not its wait.
 */
function placeCodeReady(view: View): Promise<unknown> | undefined {
  const missing = (placeCode[view] ?? []).filter(
    (part) => part.loader.current() === undefined,
  );
  return missing.length
    ? Promise.all(missing.map((part) => part.loader.load()))
    : undefined;
}
/**
 * Starts loading a place's code ahead of a navigation, when the reader
 * reaches for it (a rail or menu button under the pointer or focus), so a
 * click before the idle warm-up has fetched it waits less. A failure here is
 * left for the navigation itself to meet and offer a retry.
 */
function preloadPlace(view: View) {
  void placeCodeReady(view)?.catch(() => undefined);
}
/** Runs `navigate` now when its place's code is here, else once it is. */
function whenPlaceReady(view: View, navigate: () => void) {
  const ready = placeCodeReady(view);
  // A failed load still navigates: the view then offers a retry.
  if (ready) void ready.then(navigate, navigate);
  else navigate();
}

// The two graph views load on first visit only; their data never reaches the
// entry bundle (docs/COSMIC.md, budgets).
const BenchmarkGraphView = lazy(
  () => import("./components/lineage/BenchmarkGraphView"),
);
const ModelReleasesView = lazy(
  () => import("./components/launches/ModelReleasesView"),
);

// Views whose export listener is in place. A view sends
// unibench:export-ready right after it adds its unibench:export listener and
// unibench:export-gone when it removes it (SPEC §3.1 Work 5), so a header
// action never dispatches to a listener that is not there. Heard from the
// moment this module runs, before any view can announce. Kept out of App's
// state: an announcement re-renders only the export action that shows it,
// not the whole shell.
const exportReady = new Set<string>();
const exportWatchers = new Set<() => void>();
const hearExport = (on: boolean) => (event: Event) => {
  const v = (event as CustomEvent<unknown>).detail;
  if (typeof v !== "string" || !validViews.includes(v)) return;
  if (exportReady.has(v) === on) return;
  if (on) exportReady.add(v);
  else exportReady.delete(v);
  for (const watch of exportWatchers) watch();
};
window.addEventListener("unibench:export-ready", hearExport(true));
window.addEventListener("unibench:export-gone", hearExport(false));
/**
 * A lazy view's export action in the page header. Until the view can export
 * it stays focusable but inert: aria-disabled, described by words saying it
 * waits for the view, and a click does nothing. Once the view is ready, a
 * click sends unibench:export to it.
 */
function ExportAction({ view, name }: { view: View; name: string }) {
  const [ready, setReady] = useState(() => exportReady.has(view));
  useLayoutEffect(() => {
    // Also reads the set once now, in case the view announced between this
    // action's render and this effect.
    const watch = () => setReady(exportReady.has(view));
    exportWatchers.add(watch);
    watch();
    return () => {
      exportWatchers.delete(watch);
    };
  }, [view]);
  if (ready)
    return (
      <button
        className="button"
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("unibench:export", { detail: view }),
          )
        }
      >
        <ArrowDownToLine size={14} />
        {` ${name}`}
      </button>
    );
  const label = views.find((item) => item.id === view)!.label;
  return (
    <>
      <button
        className="button"
        aria-disabled="true"
        aria-describedby={`export-wait-${view}`}
        onClick={() => undefined}
      >
        <ArrowDownToLine size={14} />
        {` ${name}`}
      </button>
      <span id={`export-wait-${view}`} className="cs-sr">
        {`Export is available once the ${label} view has loaded.`}
      </span>
    </>
  );
}

type View =
  | "reviews"
  | "continuum"
  | "live"
  | "frontier"
  | "dashboard"
  | "observatory"
  | "journal"
  | "monitor"
  | "models"
  | "explore"
  | "ontology"
  | "releases"
  | "sources"
  | "evidence"
  | "compare"
  | "lineage"
  | "launches"
  | "model";
type Sort = "name" | "mentions" | "source" | "evidence";
const views: { id: View; label: string; icon: LucideIcon }[] = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "continuum", label: "Pulse studio", icon: House },
  { id: "reviews", label: "Benchmark intelligence", icon: ShieldCheck },
  { id: "frontier", label: "Frontier lab", icon: Atom },
  { id: "launches", label: "Model releases", icon: CalendarRange },
  { id: "live", label: "Fetch & pricing", icon: Radio },
  { id: "observatory", label: "Observatory", icon: Scan },
  { id: "models", label: "Model scores", icon: Orbit },
  { id: "monitor", label: "Agent monitor", icon: Workflow },
  { id: "explore", label: "Benchmark catalog", icon: Network },
  { id: "lineage", label: "Benchmark graph", icon: Share2 },
  { id: "ontology", label: "Ontology", icon: Layers3 },
  { id: "releases", label: "Report coverage", icon: Activity },
  { id: "sources", label: "Sources", icon: Database },
  { id: "evidence", label: "Evidence", icon: ShieldCheck },
  { id: "compare", label: "Comparison lab", icon: GitCompareArrows },
  { id: "journal", label: "Journal", icon: BookOpenText },
];
const navigationGroups: { label: string; ids: View[] }[] = [
  {
    label: "Discover",
    ids: [
      "dashboard",
      "continuum",
      "frontier",
      "launches",
      "observatory",
      "models",
    ],
  },
  {
    label: "Research",
    ids: ["reviews", "explore", "lineage", "compare", "ontology", "releases"],
  },
  { label: "Operations", ids: ["live", "monitor", "sources", "evidence"] },
  { label: "Learn", ids: ["journal"] },
];
/** Rail order: moving further down it travels "forward", up it "back". */
const navigationOrder = navigationGroups.flatMap((group) => group.ids);
/** A Model Card sits just past Model scores: opening one goes deeper. */
const railPosition = (v: View) =>
  v === "model"
    ? navigationOrder.indexOf("models") + 0.5
    : navigationOrder.indexOf(v);
function travelDirection(
  from: { view: View; post: string; model?: string },
  to: { view: View; post: string; model?: string },
): TransitionDirection {
  if (from.view === to.view) {
    // Opening a Journal post goes deeper; closing it returns. One card to
    // another is a sideways step between unrelated identities.
    if (!from.post && to.post) return "forward";
    if (from.post && !to.post) return "back";
    return "none";
  }
  const a = railPosition(from.view);
  const b = railPosition(to.view);
  if (a < 0 || b < 0) return "none";
  return b > a ? "forward" : "back";
}
/** Views without the catalog's ontology sidebar. */
const instrumentViews: View[] = [
  "dashboard",
  "observatory",
  "journal",
  "reviews",
  "live",
  "continuum",
  "frontier",
  "models",
  "monitor",
  "model",
  "lineage",
  "launches",
];
const groupOf = (v: View) =>
  v === "model"
    ? "Discover"
    : navigationGroups.find((g) => g.ids.includes(v))?.label || "Workspace";
// A Model Card is a view without a rail entry of its own.
const validViews: string[] = [...views.map((v) => v.id), "model"];
const readStored = (key: string): string[] => {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data)
      ? data.filter((id: unknown) => typeof id === "string" && byId.has(id))
      : [];
  } catch {
    return [];
  }
};
const initialParams = new URLSearchParams(window.location.search);
// Dev-only fixture for the cosmic kit's e2e spec (cosmic-kit.spec.ts);
// U19 removes it. Production builds never read the flag.
const csKit = import.meta.env.DEV && initialParams.get("csKit") === "1";
const initialFilters: Filters = {
  ...emptyFilters,
  ...Object.fromEntries(
    Object.entries(emptyFilters)
      .filter(([k]) => k !== "savedOnly")
      .map(([k]) => [k, initialParams.get(k) || ""]),
  ),
  savedOnly: initialParams.get("savedOnly") === "true",
};
const viewTitles: Record<View, [string, string]> = {
  model: [
    "Model card",
    "One identity's reported results, with every source, unit and missing value kept.",
  ],
  reviews: [
    "Benchmark intelligence",
    "Versioned evidence. Scoped reviews. Inspectable decisions.",
  ],
  continuum: [
    "Pulse studio",
    "Frontier Pulse inside the dashboard: the same story, scanner and notebook, next to your workspaces.",
  ],
  live: [
    "Fetch & pricing",
    "Fixed official sources. Transparent pricing. Observable updates.",
  ],
  frontier: [
    "Frontier lab",
    "A current release registry, connected to exact benchmark observations and the conditions behind them.",
  ],
  dashboard: [
    "Overview",
    "The newest results, every source report and where the catalog's coverage sits — all from the local snapshot.",
  ],
  observatory: [
    "Observatory",
    "Every catalog record in motion, and every acquired score cell in publication order.",
  ],
  journal: [
    "Journal",
    "Essays, a release roundup and a digest for every imported report.",
  ],
  monitor: [
    "Mission control",
    "Plan the work. Inspect the route. Rehearse every dependency.",
  ],
  models: [
    "Model intelligence",
    "Track the frontier. Compare results. Inspect the evidence.",
  ],
  explore: [
    "Frontier intelligence, mapped.",
    "Navigate the benchmarks behind the models. Discover capabilities, trace the evidence, and compare what gets measured.",
  ],
  ontology: [
    "A language for every capability.",
    "Explore a detailed, faceted ontology. Follow a capability into the exact benchmark records that evaluate it.",
  ],
  releases: [
    "What the frontier is measuring.",
    "Compare benchmark coverage across model reports. Keep the evaluation conditions attached to every mention.",
  ],
  sources: [
    "Intelligence starts at the source.",
    "Explore the primary references, benchmark hubs, and evaluation frameworks behind the catalog.",
  ],
  evidence: [
    "Built on evidence. Open to inspection.",
    "Understand the source snapshot, classification methodology, and boundaries of every comparison.",
  ],
  compare: [
    "A closer look, side by side.",
    "Compare selected benchmark records across capability, evidence, identity, and report coverage.",
  ],
  lineage: [
    "Benchmark graph",
    "Every benchmark in the catalog, grouped by capability and family, with each family's versions linked in order.",
  ],
  launches: [
    "Model releases",
    "Every sourced model release since 2023, by provider, with its source, whether the date has been independently checked, and whether the model is still on the API.",
  ],
};

/**
 * The data file each view reads first, for the page header's trace row
 * ("VIEW[09]::EXPLORE  SOURCE::DATA/RAW/ATLAS.JSON"). Only files the view
 * really imports; a view with no single source shows its place alone (T-1).
 */
// The file each view reads, for the trace row (T-1: real files only).
// Hand-over (wave 2): launches and lineage still render U0's stubs, which
// read the frontier registry and the atlas. When U17's Model releases reads
// data/releases/ledger.json and U16's Benchmark graph reads
// data/benchmarks/families.json, their entries here must follow (U10 owns
// this file from wave 2).
const viewSources: Partial<Record<View, string>> = {
  dashboard: "data/scores",
  frontier: "data/frontier/registry.json",
  launches: "data/frontier/registry.json",
  observatory: "data/raw/atlas.json",
  models: "data/scores",
  reviews: "data/reviews/epoch-reviews.json",
  explore: "data/raw/atlas.json",
  lineage: "data/raw/atlas.json",
  ontology: "data/raw/atlas.json",
  releases: "data/raw/atlas.json",
  sources: "data/raw/atlas.json",
  evidence: "data/raw/atlas.json",
  compare: "data/raw/atlas.json",
  live: "data/live/source-registry.json",
};

/**
 * The header's trace row may run on past its column, over the empty top of
 * the actions column, but never past the header's own right edge: this
 * keeps --trace-room (the room from the trace's start to that edge) up to
 * date, and CSS ends the trace in an ellipsis there. Read on resize only;
 * nothing is written while the page scrolls.
 */
function useTraceRoom(header: HTMLDivElement | null, placeKey: string) {
  useLayoutEffect(() => {
    if (!header) return;
    const trace = header.querySelector<HTMLElement>(".page-trace");
    if (!trace) return;
    const fit = () => {
      trace.style.removeProperty("--trace-room");
      const room =
        header.getBoundingClientRect().right -
        trace.getBoundingClientRect().left;
      trace.style.setProperty(
        "--trace-room",
        `${Math.max(0, Math.floor(room))}px`,
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(header);
    return () => observer.disconnect();
  }, [header, placeKey]);
}

/**
 * The site is dark only (docs/COSMIC.md): the light theme and its switch
 * are gone. The stored "unibench-theme-v2" key is neither read nor written
 * here, because Frontier Pulse still honours it until its own restyle
 * (SPEC D-15); the dashboard simply never follows it.
 */
function useSiteTheme() {
  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
  }, []);
  // The mono face is first used deep in the app (a Model Card's figures,
  // rulers and tables). Loading it only then relays out the whole card
  // about two seconds after it opens, so warm both weights once the
  // browser is idle after the first paint.
  useEffect(() => {
    const warm = () => {
      for (const weight of ["400", "700"])
        void document.fonts
          ?.load(`${weight} 1em "IBM Plex Mono"`)
          .catch(() => undefined);
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1200);
    return () => window.clearTimeout(id);
  }, []);
}

function modelEvidenceParams(modelId: string, params = new URLSearchParams()) {
  const rows = scoreObservations.filter((row) => row.modelId === modelId);
  const latest = [...rows].sort((a, b) =>
    (b.date || "").localeCompare(a.date || ""),
  );
  const first = latest.find((row) => row.value !== null) || latest[0];
  params.set("model", modelId);
  for (const key of [
    "from",
    "through",
    "undated",
    "scoreSource",
    "scoreMetric",
    "scoreTab",
    "ledgerModel",
  ])
    params.delete(key);
  if (first) {
    params.set("scoreSource", first.sourceId);
    params.set("scoreMetric", first.benchmarkId);
  } else {
    params.set("scoreTab", "ledger");
    params.set("ledgerModel", modelId);
  }
  return params;
}

function sourceEvidenceParams(
  sourceId: string,
  params = new URLSearchParams(),
) {
  const rows = scoreObservations.filter((row) => row.sourceId === sourceId);
  const first = rows.find((row) => row.value !== null) || rows[0];
  for (const key of [
    "from",
    "through",
    "undated",
    "model",
    "scoreMetric",
    "scoreTab",
    "ledgerModel",
  ])
    params.delete(key);
  params.set("scoreSource", sourceId);
  if (first) {
    params.set("model", first.modelId);
    params.set("scoreMetric", first.benchmarkId);
  }
  return params;
}

function SiteHome() {
  useSiteTheme();
  useEffect(() => {
    document.title = "Frontier Pulse — UniBench";
  }, []);
  return <ContinuumFrame />;
}

function App() {
  const productRoute =
    window.location.pathname.replace(/\/$/, "") === "/dashboard" ||
    validViews.includes(initialParams.get("view") || "");
  return productRoute ? <ProductApp /> : <SiteHome />;
}

const initialView: View = validViews.includes(initialParams.get("view") || "")
  ? (initialParams.get("view") as View)
  : "dashboard";
/**
 * The code the first place needs, for main.tsx to wait on before the first
 * render (undefined when it is all in the entry): a link straight to a lazy
 * view renders it in the first commit, as before the views were split.
 */
export const firstPlaceReady = () => placeCodeReady(initialView);

function ProductApp() {
  // Warm the lazy views one at a time once the dashboard is idle; a reader
  // who asked to save data loads each view only when opening it.
  useEffect(
    () =>
      warmWhenIdle(
        Object.values(placeCode).flatMap((parts) =>
          parts!.map((part) => part.loader),
        ),
        {
          saveData: (
            navigator as Navigator & { connection?: { saveData?: boolean } }
          ).connection?.saveData,
        },
      ),
    [],
  );
  const [view, setView] = useState<View>(initialView);
  const [post, setPost] = useState(initialParams.get("post") || "");
  // The identity a Model Card shows; `model=` is shared with Model scores.
  const [cardModel, setCardModel] = useState(
    initialParams.get("view") === "model"
      ? initialParams.get("model") || ""
      : "",
  );
  // Remounts Model scores when a new model or report is opened while it is
  // already showing, since it reads the URL only on mount.
  const [modelsRevision, setModelsRevision] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mainElement, setMainElement] = useState<HTMLElement | null>(null);
  const [progressLine, setProgressLine] = useState<HTMLDivElement | null>(null);
  const [pageHeader, setPageHeader] = useState<HTMLDivElement | null>(null);
  // The rail's journal link returns to the chapter the reader left, if any.
  const pulseHome = useMemo(() => `/${readPulsePlace()?.hash ?? ""}`, [view]);
  const [frontierVisited, setFrontierVisited] = useState(
    initialParams.get("view") === "frontier",
  );
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [monitorVisited, setMonitorVisited] = useState(
    initialParams.get("view") === "monitor",
  );
  const [selected, setSelected] = useState(
    initialParams.has("selected")
      ? initialParams.get("selected") || ""
      : "B0125",
  );
  const [saved, setSaved] = useState(() => readStored("unibench-watchlist"));
  const [compared, setCompared] = useState(() =>
    readStored("unibench-comparison").slice(0, 6),
  );
  useSiteTheme();
  const motion = useMotionSetting();
  // One scroll clock for the cosmic layers (headings, fuse, strain band,
  // ticker, section rails); it idles when the page does.
  useScrollEngine();
  const [modal, setModal] = useState<"help" | "export" | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  // A toast leaves on a timer (its exit plays meanwhile; under reduced
  // motion the timer is 0), so nothing waits on an animation event.
  const [toastLeaving, setToastLeaving] = useState(false);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<Sort>("mentions");
  const [descending, setDescending] = useState(true);
  const [selectedReleases, setSelectedReleases] = useState([
    "GPT-6 Astra",
    "Claude Fable 5.1 / Mythos 5.1",
    "Kimi K3",
  ]);
  const searchRef = useRef<HTMLInputElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const pageTitleRef = useRef<HTMLHeadingElement>(null);
  const railNavigationRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  // Rail group heads scramble on hover (an overlay; their text never changes).
  useScramble(railRef);
  // The place most recently asked for, which also sets the direction of
  // travel (back/forward included). The page on screen changes only when
  // a navigation's update runs, a frame or more after the request inside a
  // view transition (and at the next render without one), so a second
  // request made in between is compared with where the reader last asked
  // to go, not with the page still showing: that dropped card A → B → A as
  // "already on A" and ended on B. Every update still applies, in request
  // order, but one that runs after a newer one has applied is skipped, so
  // the latest request always wins whichever order the updates run in.
  const requestedPlace = useRef({
    place: { view, post, model: cardModel },
    order: 0,
  });
  const appliedOrder = useRef(0);
  // Bumped whenever a navigation applies, so the URL is rewritten even when
  // the latest request lands back on the page that was already showing.
  const [placeRevision, setPlaceRevision] = useState(0);
  /** Records a navigation; the returned update applies it unless a newer one already has. */
  const requestPlace = (
    place: { view: View; post: string; model: string },
    apply: () => void,
  ) => {
    const order = requestedPlace.current.order + 1;
    requestedPlace.current = { place, order };
    return () => {
      if (order < appliedOrder.current) return;
      appliedOrder.current = order;
      apply();
      setPlaceRevision((n) => n + 1);
    };
  };
  const pendingNavigationFocus = useRef<"heading" | "search" | null>(null);
  const modalRef = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const filtered = useMemo(
    () => filterBenchmarks(benchmarks, filters, saved),
    [filters, saved],
  );
  const sorted = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        const c =
          sort === "mentions"
            ? a.release_appearances - b.release_appearances
            : sort === "source"
              ? a.source.localeCompare(b.source)
              : sort === "evidence"
                ? a.verification_status.localeCompare(b.verification_status)
                : a.name.localeCompare(b.name);
        return (descending ? -1 : 1) * c || a.id.localeCompare(b.id);
      }),
    [filtered, sort, descending],
  );
  const pageSize = 12;
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const visiblePage = Math.min(page, pages - 1);
  const rows = sorted.slice(
    visiblePage * pageSize,
    (visiblePage + 1) * pageSize,
  );
  const selectedItem = byId.get(selected);
  const allCounts = useMemo(() => domainCounts(benchmarks), []);
  const activeFilterCount = Object.entries(filters).filter(([, v]) =>
    Boolean(v),
  ).length;
  const primaryCoverage = useMemo(
    () => domainCounts(filtered, true).filter((d) => d.count > 0).length,
    [filtered],
  );
  const updateFilter = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
  };
  const reset = () => {
    setFilters({ ...emptyFilters });
    setPage(0);
  };
  const go = (
    v: View,
    focus: "heading" | "search" = "heading",
    nextPost = "",
    nextModel?: string,
    shared?: HTMLElement | null,
  ) => {
    setMobileNav(false);
    const from = requestedPlace.current.place;
    const targetModel = v === "model" ? (nextModel ?? from.model) : from.model;
    if (
      v === from.view &&
      nextPost === from.post &&
      targetModel === from.model
    ) {
      if (focus === "search") {
        searchRef.current?.scrollIntoView({
          block: "center",
          behavior: "instant",
        });
        searchRef.current?.focus({ preventScroll: true });
      }
      return;
    }
    pendingNavigationFocus.current = focus;
    // Each workspace and journal post is its own history entry, so Back
    // returns to where the reader came from.
    history.pushState(null, "", location.href);
    const leavingCard =
      from.view === "model" && v === "models" ? from.model : "";
    const to = { view: v, post: nextPost, model: targetModel };
    // Recorded now, so a newer request made while this one's code loads
    // still wins (requestPlace).
    const update = requestPlace(to, () => {
      setView(v);
      setPost(nextPost);
      setCardModel(targetModel);
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    whenPlaceReady(v, () => {
      // Kept views mount with their code, never through a wait.
      if (v === "frontier") setFrontierVisited(true);
      if (v === "monitor") setMonitorVisited(true);
      withViewTransition(update, travelDirection(from, to), { shared });
      // Model scores opens on the model whose card was showing.
      if (leavingCard)
        withParams((params) => modelEvidenceParams(leavingCard, params));
    });
  };
  const withParams = (edit: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(location.search);
    edit(params);
    history.replaceState(null, "", `${location.pathname}?${params}`);
  };
  const openScoreSource = (
    sourceId: string,
    metricId?: string,
    modelId?: string,
  ) => {
    if (view === "models") setModelsRevision((n) => n + 1);
    go("models");
    withParams((params) => {
      sourceEvidenceParams(sourceId, params);
      params.set("view", "models");
      if (metricId) {
        params.set("scoreMetric", metricId);
        const first = scoreObservations.find(
          (row) =>
            row.sourceId === sourceId &&
            row.benchmarkId === metricId &&
            row.value !== null,
        );
        if (first) params.set("model", first.modelId);
      }
      if (modelId) params.set("model", modelId);
    });
    const source = scoreSources.find((s) => s.id === sourceId);
    if (source)
      recordResume({ kind: "report", id: sourceId, label: source.name });
  };
  const openScoreModel = (modelId: string) => {
    if (view === "models") setModelsRevision((n) => n + 1);
    go("models");
    withParams((params) => {
      modelEvidenceParams(modelId, params);
      params.set("view", "models");
    });
    const model = frontierModelById.get(modelId);
    if (model) recordResume({ kind: "model", id: modelId, label: model.name });
  };
  const openModelCard = (
    id: string,
    opts?: { observationId?: string; shared?: HTMLElement | null },
  ) => {
    go("model", "heading", "", id, opts?.shared);
    withParams((params) => {
      params.set("view", "model");
      params.set("model", id);
      for (const key of [
        "scoreSource",
        "scoreMetric",
        "scoreTab",
        "ledgerModel",
        "observation",
        "from",
        "through",
        "undated",
        "liveTab",
        "liveSource",
        "sourceKind",
        "priceModel",
      ])
        params.delete(key);
      if (opts?.observationId) params.set("mcObs", opts.observationId);
      else params.delete("mcObs");
    });
    const label = identityName(id);
    if (label) recordResume({ kind: "model", id, label });
  };
  // Every surface links to cards through ModelCardLink's window event.
  const openModelCardRef = useRef(openModelCard);
  openModelCardRef.current = openModelCard;
  // A clicked post title (`shared`) flies into the article's heading.
  const openPost = (slug: string, shared?: HTMLElement | null) => {
    go("journal", "heading", slug, undefined, shared);
    const entry = postBySlug.get(slug);
    if (entry) recordResume({ kind: "post", id: slug, label: entry.title });
  };
  // Journal figures and links open the exact workspace state they cite.
  const openDestination = (to: FigureDestination) => {
    // A card link names its model in the URL; go("model") alone would keep
    // the card that was open before.
    if (to.view === "model") {
      if (to.params?.model)
        openModelCard(to.params.model, { observationId: to.params.mcObs });
      return;
    }
    if (to.view === "models" && view === "models")
      setModelsRevision((n) => n + 1);
    go(to.view);
    if (to.params)
      withParams((params) => {
        for (const [key, value] of Object.entries(to.params!))
          params.set(key, value);
      });
    // A Pulse studio chapter: the frame opens at the URL's hash. Set last,
    // since writing the params replaces the whole URL.
    if (to.hash)
      history.replaceState(
        null,
        "",
        `${location.pathname}${location.search}${to.hash}`,
      );
  };
  const runPaletteAction = (action: PaletteAction) => {
    if (action.kind === "view") go(action.view as View);
    else if (action.kind === "report") openScoreSource(action.sourceId);
    else if (action.kind === "model") openModelCard(action.modelId);
    else if (action.kind === "post") openPost(action.slug);
    else if (action.kind === "benchmark") {
      setSelected(action.id);
      updateFilter({ ...emptyFilters, query: action.id });
      go("explore");
    } else {
      // Inside Pulse studio a chapter opens in place, not on the home page.
      const chapter = view === "continuum" ? chapterForHref(action.href) : null;
      if (chapter)
        document
          .querySelector<HTMLIFrameElement>(".continuum-frame")
          ?.contentWindow?.postMessage(
            { type: "unibench:pulse-go", act: chapter.act },
            window.location.origin,
          );
      else window.location.assign(action.href);
    }
  };
  const chooseDomain = (id: string) => {
    updateFilter({ domain: id, leaf: "" });
    go("explore");
  };
  const chooseLeaf = (id: string) => {
    updateFilter({ domain: id.split(".")[0], leaf: id });
    go("explore");
  };
  const notify = (message: string) => {
    setToastLeaving(false);
    setToast(message);
  };
  const toggleCompare = (id: string) =>
    setCompared((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      if (current.length >= 6) {
        notify("Compare up to 6 records. Remove one to add another.");
        return current;
      }
      return [...current, id];
    });
  const toggleSave = (id: string) =>
    setSaved((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  const exportRows = (format: "json" | "csv") => {
    downloadFile(
      `unibench-${filtered.length}-records-2026-09-06.${format}`,
      format === "json" ? exportJson(filtered) : exportCsv(filtered),
      format === "json" ? "application/json" : "text/csv;charset=utf-8",
    );
    setModal(null);
    notify(`${filtered.length} records exported as ${format.toUpperCase()}.`);
  };

  useEffect(() => {
    if (!mobileNav) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first =
      navigationRef.current?.querySelector<HTMLButtonElement>("button");
    first?.focus();
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = Array.from(
        navigationRef.current?.querySelectorAll<HTMLElement>(
          "button, a[href], input, select, [tabindex='0']",
        ) || [],
      ).filter(
        (item) =>
          !item.hasAttribute("disabled") && item.getClientRects().length > 0,
      );
      const firstItem = items[0];
      const lastItem = items.at(-1);
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem?.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem?.focus();
      }
    };
    const closeOnDesktop = () => {
      if (window.innerWidth > 1100) setMobileNav(false);
    };
    document.addEventListener("keydown", trapFocus);
    window.addEventListener("resize", closeOnDesktop);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", trapFocus);
      window.removeEventListener("resize", closeOnDesktop);
      menuButtonRef.current?.focus({ preventScroll: true });
    };
  }, [mobileNav]);

  useEffect(() => {
    const destination = pendingNavigationFocus.current;
    if (!destination) return;
    // A page passed through on the way to a newer request leaves the focus
    // move to the page the reader asked for last.
    if (appliedOrder.current !== requestedPlace.current.order) return;
    pendingNavigationFocus.current = null;
    const target =
      destination === "search" ? searchRef.current : pageTitleRef.current;
    if (destination === "search")
      target?.scrollIntoView({ block: "center", behavior: "instant" });
    target?.focus({ preventScroll: true });
  }, [view, post, cardModel, placeRevision]);
  useSlidingIndicator(
    railNavigationRef,
    '.rail-button:is([aria-current="page"], [aria-current="true"])',
    view,
  );
  const placeKey = `${view}:${post}:${view === "model" ? cardModel : ""}`;
  useScrollReveal(mainElement, placeKey);
  useScrollEdgeFades(mainElement, placeKey);
  useScrollProgress(progressLine, pageHeader, placeKey);
  useTraceRoom(pageHeader, placeKey);
  // A new place brings new headings and a new page height: the engine
  // re-reads its targets on the next frame.
  useEffect(() => kickScroll(), [placeKey]);
  const pageTitle = viewTitles[view][0];
  // The page title decodes on the first visit to each view in a session
  // (D-24: an overlay; the heading's text and name never change), and its
  // longest word sets the guard that keeps it inside its column.
  useDecode(pageTitleRef, pageTitle, view);
  useLongWordGuard(pageTitleRef, pageTitle);
  // Main still flips data-enter and carries view-enter on each new place,
  // but no stylesheet rule matches either any more: the section cascade and
  // title entrance they drove were deleted, and the view transition is now
  // the one page arrival. The markers stay until a follow-up removes the
  // effect.
  useEffect(() => {
    if (!mainElement) return;
    mainElement.dataset.enter = mainElement.dataset.enter === "a" ? "b" : "a";
    mainElement.classList.add("view-enter");
  }, [mainElement, view, cardModel]);
  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(location.search);
      const next = params.get("view") || "dashboard";
      const restored = validViews.includes(next) ? (next as View) : "dashboard";
      const restoredPost = params.get("post") || "";
      const from = requestedPlace.current.place;
      // Back and Forward leave focus where it is, even when they overtake
      // a link that asked to move it.
      pendingNavigationFocus.current = null;
      const restoredModel =
        restored === "model" ? params.get("model") || "" : from.model;
      const to = { view: restored, post: restoredPost, model: restoredModel };
      const update = requestPlace(to, () => {
        if (restored === "monitor") setMonitorVisited(true);
        if (restored === "frontier") setFrontierVisited(true);
        setView(restored);
        setPost(restoredPost);
        setCardModel(restoredModel);
      });
      whenPlaceReady(restored, () =>
        withViewTransition(update, travelDirection(from, to)),
      );
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    // Tabs name the page first: workspaces by their navigation label,
    // Journal posts by their title.
    const entry = view === "journal" && post ? postBySlug.get(post) : undefined;
    const cardName = view === "model" ? identityName(cardModel) : null;
    document.title = entry
      ? `${entry.title} — UniBench Journal`
      : view === "model"
        ? cardName
          ? `${cardName} — Model card — UniBench`
          : "Model not found — UniBench"
        : `${views.find((item) => item.id === view)?.label} — UniBench`;
  }, [view, post, cardModel]);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<OpenModelCardDetail>).detail;
      if (detail?.modelId) openModelCardRef.current(detail.modelId, detail);
    };
    window.addEventListener("unibench:open-model-card", open);
    return () => window.removeEventListener("unibench:open-model-card", open);
  }, []);
  // Any surface can open another workspace in place with a
  // "unibench:open-destination" event carrying a FigureDestination.
  const openDestinationRef = useRef(openDestination);
  openDestinationRef.current = openDestination;
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<FigureDestination>).detail;
      if (detail?.view) openDestinationRef.current(detail);
    };
    window.addEventListener("unibench:open-destination", open);
    return () => window.removeEventListener("unibench:open-destination", open);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("unibench-watchlist", JSON.stringify(saved));
      localStorage.setItem("unibench-comparison", JSON.stringify(compared));
    } catch {
      /* Selection remains usable without storage. */
    }
  }, [saved, compared]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set("view", view);
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, String(value));
      else params.delete(key);
    });
    if (instrumentViews.includes(view)) params.delete("selected");
    else params.set("selected", selected);
    if (view === "journal" && post) params.set("post", post);
    else params.delete("post");
    // `model` is shared with Model scores and never deleted; the card's own
    // selected result (mcObs) only lives on the card.
    if (view === "model") params.set("model", cardModel);
    else params.delete("mcObs");
    history.replaceState(
      null,
      "",
      `${location.pathname}?${params.toString()}${location.hash}`,
    );
  }, [filters, view, selected, post, cardModel, placeRevision]);
  useEffect(() => {
    if (!toast) return;
    if (toastLeaving) {
      const gone = setTimeout(
        () => {
          setToast("");
          setToastLeaving(false);
        },
        motionMs("--motion-disclose", 200),
      );
      return () => clearTimeout(gone);
    }
    const timer = setTimeout(() => setToastLeaving(true), 4000);
    return () => clearTimeout(timer);
  }, [toast, toastLeaving]);
  useEffect(() => {
    if (modal) {
      returnFocus.current = document.activeElement as HTMLElement;
      modalRef.current?.showModal();
    } else if (modalRef.current?.open) {
      modalRef.current.close();
      returnFocus.current?.focus();
    }
  }, [modal]);
  // ⌘K inside Pulse studio's frame arrives as this event (ContinuumFrame).
  useEffect(() => {
    const open = () => setPaletteOpen(true);
    window.addEventListener("unibench:open-palette", open);
    return () => window.removeEventListener("unibench:open-palette", open);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const dialogOpen = Boolean(document.querySelector("dialog[open]"));
      const target = e.target as HTMLElement;
      const editable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        // Like every global shortcut, the palette stays behind other dialogs.
        if (document.querySelector("dialog[open]:not(.palette)")) return;
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (!dialogOpen && e.key === "/" && !editable) {
        e.preventDefault();
        go("explore", "search");
      }
      if (e.key === "Escape") {
        setModal(null);
        setMobileNav(false);
      }
      if (e.key === "?" && !editable && !dialogOpen) setModal("help");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, view, post]);

  // What the top bar's status pill says, in its two parts; the ticker
  // repeats exactly these words.
  const statusLabel =
    view === "reviews"
      ? "Version-scoped reviews"
      : view === "continuum"
        ? "Connected story"
        : view === "monitor"
          ? "Local simulation"
          : view === "live"
            ? "Official source paths"
            : view === "frontier" || view === "launches"
              ? "Registry updated"
              : view === "lineage"
                ? "Catalog snapshot"
                : "Snapshot";
  const statusValue =
    view === "reviews"
      ? "Source-linked"
      : view === "continuum"
        ? "Local workspace"
        : view === "monitor"
          ? "No executor"
          : view === "live"
            ? "Local fetch"
            : view === "frontier" || view === "launches"
              ? formatDay(releaseRegistry.verifiedAt.slice(0, 10))
              : view === "lineage"
                ? formatDay(String(atlas.stats.snapshot_date))
                : instrumentViews.includes(view)
                  ? `Through ${formatDay(
                      [...scoreSources]
                        .map((source) => source.retrievedAt.slice(0, 10))
                        .sort()
                        .at(-1),
                    )}`
                  : formatDay(String(atlas.stats.snapshot_date));
  const placeLabel =
    view === "model"
      ? identityName(cardModel) || "Model not found"
      : views.find((item) => item.id === view)?.label || "";
  // The page's kicker frame: group, place and the status pill's words.
  const kickerLabel = `${groupOf(view)} :: ${placeLabel} :: ${statusLabel} · ${statusValue}`;
  // "VIEW[09]::EXPLORE": the view's real place in the rail, 1-based.
  const railIndex = String(navigationOrder.indexOf(view) + 1).padStart(2, "0");

  return (
    <div
      className={`app-shell design-v2 ${instrumentViews.includes(view) ? "model-shell" : "catalog-shell"}`}
      data-workspace={view}
    >
      <a className="skip-link" href="#main-content">
        Skip to benchmark workspace
      </a>
      {/* The CRT strain band: visible only while the page is scrolling
          (opacity is the engine's --speed), still and empty at rest. */}
      <div className="cs-strain" data-cs-speed="" aria-hidden="true" />
      {/* A Journal article draws its own reading progress. */}
      {!(view === "journal" && post) && (
        <div
          className="scroll-progress"
          ref={setProgressLine}
          data-cs-fuse=""
          aria-hidden="true"
        >
          <i />
        </div>
      )}
      <nav
        className="icon-rail"
        aria-label="Workspace navigation"
        ref={railRef}
      >
        <a className="rail-brand" aria-label="UniBench home" href="/">
          <span className="brand-glyph" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="rail-brand-word">UniBench</span>
        </a>
        <div
          className="rail-navigation has-sliding-indicator"
          ref={railNavigationRef}
        >
          {navigationGroups.map((group) => (
            <div className="rail-group" key={group.label}>
              <span className="rail-section-label" data-scramble="">
                {group.label}
              </span>
              {group.ids.map((id) => {
                const item = views.find((entry) => entry.id === id)!;
                return (
                  <button
                    className="rail-button"
                    key={id}
                    aria-label={
                      id === "compare" ? "Comparison workspace" : item.label
                    }
                    title={item.label}
                    aria-current={
                      view === id
                        ? "page"
                        : view === "model" && id === "models"
                          ? "true"
                          : undefined
                    }
                    onPointerEnter={() => preloadPlace(id)}
                    onFocus={() => preloadPlace(id)}
                    onClick={() => go(id)}
                  >
                    <item.icon size={17} strokeWidth={1.6} />
                    <span className="rail-label">{item.label}</span>
                    {id === "compare" && compared.length > 0 && (
                      <span className="rail-badge">{compared.length}</span>
                    )}
                  </button>
                );
              })}
              {group.label === "Learn" && (
                <a
                  className="rail-button"
                  href={pulseHome}
                  aria-label="Frontier Pulse"
                  title="Frontier Pulse — the story on the home page, where you left off"
                >
                  <Newspaper size={17} strokeWidth={1.6} />
                  <span className="rail-label">Frontier Pulse</span>
                </a>
              )}
            </div>
          ))}
        </div>
        <div className="rail-footer">
          {/* A Stripe Payment Link, shown only once one is configured
              (lib/support.ts): a plain link, nothing loads until it is
              followed. */}
          {supportUrl && (
            <a
              className="rail-button"
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Buy us a coffee (${supportNote})`}
              title="Support UniBench · Stripe"
            >
              <Coffee size={17} strokeWidth={1.6} aria-hidden="true" />
              <span className="rail-label">Buy us a coffee</span>
            </a>
          )}
          <button
            className="rail-button"
            aria-label="Keyboard shortcuts and help"
            title="Help · ?"
            onClick={() => setModal("help")}
          >
            <CircleHelp size={17} />
            <span className="rail-label">Help & shortcuts</span>
            <kbd>?</kbd>
          </button>
          <span className="rail-local-note">
            <span className="status-dot" /> Local research workspace
          </span>
        </div>
      </nav>
      <div className="workspace">
        <header className="topbar">
          {/* navScan: a flare sheen crosses the bar's rule twice per
              arrival, then the bar is still (D-4). */}
          <i
            className="cs-nav-scan"
            data-ambient=""
            key={placeKey}
            aria-hidden="true"
          />
          <div className="brand">
            <button
              className="icon-button mobile-menu-button"
              ref={menuButtonRef}
              aria-label="Toggle navigation"
              aria-expanded={mobileNav}
              aria-controls="ontology-navigation"
              onClick={() => setMobileNav(!mobileNav)}
            >
              {mobileNav ? <X size={18} /> : <Menu size={18} />}
            </button>
            <span className="brand-mark">
              <Fingerprint size={23} />
            </span>
            <a className="brand-name" href="/" aria-label="UniBench home">
              <span className="brand-glyph" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="brand-word">UniBench</span>
            </a>
            <span className="brand-slash">/</span>
            <span className="brand-subtitle">
              <span className="brand-crumb">{groupOf(view)}</span>
              <span className="brand-crumb-sep" aria-hidden="true">
                /
              </span>
              {view === "model" && (
                <>
                  <button
                    className="brand-crumb-link"
                    onClick={() => go("models")}
                  >
                    Model scores
                  </button>
                  <span className="brand-crumb-sep" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              <span className="brand-crumb-current">
                {view === "model"
                  ? identityName(cardModel) || "Model not found"
                  : views.find((item) => item.id === view)?.label}
              </span>
            </span>
          </div>
          <div className="topbar-actions">
            <a
              className="workspace-home-link"
              href="/"
              aria-label="Back to Frontier Pulse"
              title="Back to Frontier Pulse, the UniBench home page"
            >
              <House size={16} />
              <span>Frontier Pulse</span>
            </a>
            <span className="status-pill">
              {/* The parts are spans only so a phone can show the date
                  alone (the label and "Through" stay for screen readers);
                  the pill's text is unchanged. */}
              <span className="status-dot" />{" "}
              <span className="status-label">{statusLabel}</span>{" "}
              <strong>
                {statusValue.startsWith("Through ") ? (
                  <>
                    <span className="status-through">Through </span>
                    {statusValue.slice("Through ".length)}
                  </>
                ) : (
                  statusValue
                )}
              </strong>
            </span>
            <span className="topbar-divider" />
            <button
              className="icon-button motion-toggle"
              aria-label="Reduce motion"
              aria-pressed={motion.reduced}
              disabled={motion.system}
              title={
                motion.system
                  ? "Motion is reduced by your system setting"
                  : motion.reduced
                    ? "Motion reduced — press to follow your system setting"
                    : "Reduce motion across the dashboard"
              }
              onClick={() =>
                setMotionSetting(
                  motion.setting === "reduced" ? "system" : "reduced",
                )
              }
            >
              {motion.reduced ? <Check size={16} /> : <Waves size={16} />}
            </button>
            <button
              className="command-button"
              aria-label="Search everything"
              aria-haspopup="dialog"
              onClick={() => setPaletteOpen(true)}
            >
              <Search size={14} />
              <span className="command-label">Search everything</span>
              <kbd>⌘ K</kbd>
            </button>
          </div>
        </header>
        <div className={`app-body ${mobileNav ? "mobile-nav-open" : ""}`}>
          {mobileNav && (
            <button
              className="navigation-dismiss"
              aria-label="Close navigation backdrop"
              onClick={() => setMobileNav(false)}
            />
          )}
          <aside
            id="ontology-navigation"
            ref={navigationRef}
            className="sidebar"
            role={mobileNav ? "dialog" : undefined}
            aria-modal={mobileNav ? true : undefined}
            aria-label={mobileNav ? "Workspace menu" : "Ontology navigation"}
          >
            <div className="mobile-menu-heading">
              <span>Navigate UniBench</span>
              <button
                className="icon-button"
                aria-label="Close navigation"
                onClick={() => setMobileNav(false)}
              >
                <X size={18} />
              </button>
            </div>
            <nav className="mobile-global-nav" aria-label="Mobile workspaces">
              <button
                className="nav-item"
                aria-haspopup="dialog"
                onClick={() => {
                  // This drawer action disappears when the palette opens.
                  // Give the palette a visible trigger to restore on dismissal.
                  menuButtonRef.current?.focus({ preventScroll: true });
                  setMobileNav(false);
                  setPaletteOpen(true);
                }}
              >
                <Search size={18} aria-hidden="true" />
                <span>Search everything</span>
              </button>
              {navigationGroups.map((group) => (
                <div className="mobile-workspace-group" key={group.label}>
                  <span className="rail-section-label">{group.label}</span>
                  {group.ids.map((id) => {
                    const item = views.find((entry) => entry.id === id)!;
                    return (
                      <button
                        key={id}
                        className="nav-item"
                        aria-current={
                          view === id
                            ? "page"
                            : view === "model" && id === "models"
                              ? "true"
                              : undefined
                        }
                        onPointerEnter={() => preloadPlace(id)}
                        onFocus={() => preloadPlace(id)}
                        onClick={() => go(id)}
                      >
                        <item.icon size={18} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
              <button
                className="nav-item"
                onClick={() => {
                  setMobileNav(false);
                  setModal("help");
                }}
              >
                <CircleHelp size={18} />
                <span>Help & shortcuts</span>
              </button>
              {supportUrl && (
                <a
                  className="nav-item"
                  href={supportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Coffee size={18} aria-hidden="true" />
                  <span>Buy us a coffee</span>
                  <span className="sr-only"> ({supportNote})</span>
                </a>
              )}
            </nav>
            <div>
              <div className="sidebar-title">
                WORKSPACE <span>01</span>
              </div>
              <div className="sidebar-section">
                <button
                  className="nav-item"
                  aria-current={
                    view === "explore" && !filters.domain && !filters.savedOnly
                      ? "page"
                      : undefined
                  }
                  onClick={() => {
                    reset();
                    go("explore");
                  }}
                >
                  <span className="nav-icon">
                    <Globe2 size={15} />
                  </span>
                  <span className="nav-label">All benchmarks</span>
                  <span className="nav-count">527</span>
                </button>
                <button
                  className="nav-item"
                  aria-current={
                    filters.savedOnly && view === "explore" ? "page" : undefined
                  }
                  onClick={() => {
                    reset();
                    updateFilter({ savedOnly: true });
                    go("explore");
                  }}
                >
                  <span className="nav-icon">
                    <Bookmark size={15} />
                  </span>
                  <span className="nav-label">Watchlist</span>
                  <span className="nav-count">{saved.length}</span>
                </button>
                <button
                  className="nav-item"
                  aria-current={view === "compare" ? "page" : undefined}
                  onClick={() => go("compare")}
                >
                  <span className="nav-icon">
                    <GitCompareArrows size={15} />
                  </span>
                  <span className="nav-label">Comparison lab</span>
                  <span className="nav-count">{compared.length}</span>
                </button>
              </div>
            </div>
            <div>
              <div className="sidebar-title">
                CAPABILITY ONTOLOGY <Layers3 size={12} />
              </div>
              <div className="sidebar-section">
                {allCounts.map((d) => (
                  <div key={d.id}>
                    <button
                      className="nav-item domain-nav"
                      aria-current={
                        filters.domain === d.id && view === "explore"
                          ? "page"
                          : undefined
                      }
                      onClick={() =>
                        chooseDomain(filters.domain === d.id ? "" : d.id)
                      }
                    >
                      <span
                        className="legend-dot ev-ink"
                        style={
                          {
                            "--ev-ink": domainColor(d.id),
                            background: "var(--ev-ink-drawn)",
                          } as CSSProperties
                        }
                      />
                      <span className="nav-label">{d.shortLabel}</span>
                      <span className="nav-count">{d.count}</span>
                      <ChevronRight
                        size={11}
                        className={
                          filters.domain === d.id ? "chevron-open" : ""
                        }
                      />
                    </button>
                    {filters.domain === d.id && (
                      <div className="sidebar-children">
                        {d.children.map((c) => {
                          const count = benchmarks.filter((b) =>
                            b.classification.leaves.includes(c.id),
                          ).length;
                          return (
                            <button
                              key={c.id}
                              className={`sidebar-leaf ${filters.leaf === c.id ? "active" : ""}`}
                              onClick={() => chooseLeaf(c.id)}
                              title={c.description}
                            >
                              <span>{c.label}</span>
                              <small>{count}</small>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <button
                className="nav-item"
                aria-current={
                  filters.domain === "unresolved" ? "page" : undefined
                }
                onClick={() => chooseDomain("unresolved")}
              >
                <span
                  className="legend-dot ev-ink"
                  style={
                    {
                      "--ev-ink": domainColor("unresolved"),
                      background: "var(--ev-ink-drawn)",
                    } as CSSProperties
                  }
                />
                <span className="nav-label">Unresolved</span>
                <span className="nav-count">
                  {
                    benchmarks.filter(
                      (b) => b.classification.primaryDomain === "unresolved",
                    ).length
                  }
                </span>
              </button>
              <button className="ontology-link" onClick={() => go("ontology")}>
                Explore full ontology <ArrowUpRight size={12} />
              </button>
            </div>
            <div className="sidebar-note">
              <div className="note-orbit">
                <Atom size={23} strokeWidth={1} />
              </div>
              <strong>Context before conclusions.</strong>
              <p>
                A benchmark is more than a score. Keep its task, conditions, and
                evidence together.
              </p>
              <button className="text-button" onClick={() => go("evidence")}>
                Our methodology <ArrowRight size={12} />
              </button>
            </div>
            <div className="sidebar-bottom">
              <span>527 RECORDS · {capabilityCount} CAPABILITIES</span>
              <span>
                LOCAL WORKSPACE <span className="status-dot" />
              </span>
            </div>
          </aside>
          <main
            ref={setMainElement}
            className={`main-content ${instrumentViews.includes(view) ? "models-page" : ""} ${["dashboard", "observatory", "monitor"].includes(view) ? "instrument-page" : ""} ${view === "frontier" ? "frontier-page" : ""}`}
            id="main-content"
            data-workspace={view}
          >
            {view !== "journal" && view !== "model" && (
              <div className="page-header" ref={setPageHeader}>
                <div>
                  {/* Kicker frame line and trace row are pseudo-content
                      (no text, no name): the breadcrumb, the title and
                      the status pill say the same things in words. */}
                  <FrameLine
                    className="page-kicker"
                    label={kickerLabel}
                    style={
                      {
                        "--kicker-chars": kickerLabel.length,
                      } as CSSProperties
                    }
                  />
                  <h1
                    className="page-title cs-display"
                    ref={pageTitleRef}
                    tabIndex={-1}
                    aria-label={pageTitle}
                  >
                    {pageTitle}
                    <TitleCursor key={placeKey} />
                  </h1>
                  <p className="page-description">{viewTitles[view][1]}</p>
                  <TraceRow
                    className="page-trace"
                    parts={[
                      [`VIEW[${railIndex}]`, view],
                      ...(viewSources[view]
                        ? ([["SOURCE", viewSources[view]!]] as [
                            string,
                            string,
                          ][])
                        : []),
                    ]}
                  />
                </div>
                <div className="header-actions">
                  {view === "reviews" ? (
                    <a
                      className="button"
                      href="/dashboard?view=live&sourceKind=review"
                    >
                      <Radio size={16} /> Review source checks{" "}
                      <ArrowUpRight size={16} />
                    </a>
                  ) : view === "frontier" ? (
                    <button className="button" onClick={() => go("live")}>
                      <Radio size={16} /> Fetch official data{" "}
                      <ArrowUpRight size={16} />
                    </button>
                  ) : view === "live" ? (
                    <button className="button" onClick={() => go("frontier")}>
                      <Atom size={16} /> Explore releases
                    </button>
                  ) : view === "dashboard" || view === "observatory" ? (
                    <>
                      <button className="button" onClick={() => go("models")}>
                        <Orbit size={16} /> Compare models
                      </button>
                      <button
                        className="button primary"
                        onClick={() => go("monitor")}
                      >
                        <Workflow size={16} /> Plan a task
                      </button>
                    </>
                  ) : view === "monitor" ? (
                    <button className="button" onClick={() => go("models")}>
                      <Orbit size={16} /> Inspect model evidence
                    </button>
                  ) : view === "models" ? (
                    <button className="button" onClick={() => go("explore")}>
                      <Network size={16} /> Benchmark atlas{" "}
                      <ArrowUpRight size={15} />
                    </button>
                  ) : view === "lineage" ? (
                    <>
                      <button className="button" onClick={() => go("explore")}>
                        <Network size={16} /> Benchmark catalog
                      </button>
                      <ExportAction
                        view="lineage"
                        name="Export families (CSV)"
                      />
                    </>
                  ) : view === "launches" ? (
                    <>
                      <ExportAction
                        view="launches"
                        name="Export ledger (CSV)"
                      />
                      <button
                        className="button"
                        onClick={() =>
                          openDestination({
                            view: "live",
                            label: "Fetch & pricing",
                            params: { liveTab: "availability" },
                          })
                        }
                      >
                        <Radio size={16} /> API availability
                      </button>
                    </>
                  ) : view === "compare" ? (
                    <button
                      className="button primary"
                      onClick={() => go("explore")}
                    >
                      <Network size={16} /> Add benchmarks{" "}
                      <ArrowUpRight size={15} />
                    </button>
                  ) : (
                    <>
                      <button
                        className="button"
                        onClick={() => setModal("export")}
                      >
                        <ArrowDownToLine size={14} /> Export data
                      </button>
                      {/* Secondary, never primary: amber here would mark an
                          action that is not the page's own, next to the
                          amber selections in the catalog below. */}
                      <button className="button" onClick={() => go("compare")}>
                        <GitCompareArrows size={14} />{" "}
                        {compared.length === 0 ? (
                          "Comparison lab"
                        ) : (
                          <>
                            Compare{" "}
                            <span className="button-count">
                              {compared.length}
                            </span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            {csKit && <CosmicKitFixture />}
            {view === "explore" && (
              // Every figure is read from the snapshot itself, so the line
              // cannot drift from the catalog it summarises.
              <div className="stats-strip">
                <Stat
                  value={String(benchmarks.length)}
                  label="Catalog records"
                  detail="Versions, tracks and implementations"
                />
                <Stat
                  value={String(domains.length)}
                  label="Capability domains"
                  detail={`${capabilityCount} detailed capabilities`}
                />
                <Stat
                  value={String(atlas.stats.release_benchmark_mentions)}
                  label="Report mentions"
                  detail={`In ${atlas.stats.release_report_groups} report groups`}
                />
                <Stat
                  value={String(atlas.platforms.length)}
                  label="Source hubs"
                  detail={`${atlas.stats.unique_benchmark_reference_urls} distinct benchmark references`}
                />
                <Stat
                  value={String(atlas.stats.report_only_records)}
                  label="Report-only records"
                  detail="No public reference established"
                />
              </div>
            )}
            <div
              className="view-tabs"
              role="navigation"
              aria-label="Atlas views"
            >
              {views.map((v) => (
                <button
                  key={v.id}
                  className={view === v.id ? "active" : ""}
                  aria-current={view === v.id ? "page" : undefined}
                  onClick={() => go(v.id)}
                >
                  <v.icon size={14} />
                  {v.label}
                  {v.id === "ontology" && (
                    <span className="tab-count">{capabilityCount}</span>
                  )}
                </button>
              ))}
              {/* A dated snapshot, said in words: no live dot, since nothing
                  here updates while the page is open. */}
              <span className="tabs-end">
                Catalog snapshot {formatDay(String(atlas.stats.snapshot_date))}
              </span>
            </div>
            {view === "explore" && (
              <>
                <div className="context-strip">
                  <div className="breadcrumb">
                    <button onClick={reset}>All benchmarks</button>
                    {filters.domain && (
                      <>
                        <ChevronRight size={11} />
                        <button onClick={() => updateFilter({ leaf: "" })}>
                          {domainFor(filters.domain)?.label || filters.domain}
                        </button>
                      </>
                    )}
                    {filters.leaf && (
                      <>
                        <ChevronRight size={11} />
                        <strong>{leafLabel(filters.leaf)}</strong>
                      </>
                    )}
                  </div>
                  <span>
                    <b>{filtered.length}</b> records in view{" "}
                    <span> / {primaryCoverage} primary domains</span>
                  </span>
                </div>
                <div
                  className={`workspace-grid ${!selectedItem ? "without-inspector" : ""}`}
                >
                  <div className="data-main">
                    <CapabilityMap
                      items={filtered}
                      selected={selected}
                      domain={filters.domain}
                      onSelect={setSelected}
                      onDomain={chooseDomain}
                      emptyReason={filters.savedOnly ? "watchlist" : "filters"}
                      filters={filters}
                      saved={saved}
                    />
                    <section
                      className="panel catalog-panel"
                      aria-label="Benchmark catalog"
                    >
                      <div className="panel-header">
                        <div>
                          <span className="panel-kicker">
                            Benchmark directory
                          </span>
                          {/* Focusable by script only: the inspector's last
                              fallback when the control that opened it is gone. */}
                          <h2 className="panel-title" tabIndex={-1}>
                            Explore the catalog{" "}
                            <span className="tiny-tag">{filtered.length}</span>
                          </h2>
                        </div>
                        <button
                          className={`button small ${advanced ? "is-selected" : ""}`}
                          aria-expanded={advanced}
                          aria-controls="advanced-filters"
                          onClick={() => setAdvanced(!advanced)}
                        >
                          <SlidersHorizontal size={13} /> Filters
                          {activeFilterCount > 0 && (
                            <span className="tiny-tag">
                              {activeFilterCount}
                            </span>
                          )}
                        </button>
                      </div>
                      <div className="catalog-toolbar">
                        <div className="search-field">
                          <Search size={15} />
                          <input
                            ref={searchRef}
                            aria-label="Search benchmark catalog"
                            placeholder="Search benchmarks, capabilities, sources…"
                            value={filters.query}
                            onChange={(e) =>
                              updateFilter({ query: e.target.value })
                            }
                          />
                          {filters.query ? (
                            <button
                              className="icon-button"
                              aria-label="Clear search"
                              onClick={() => updateFilter({ query: "" })}
                            >
                              <X size={12} />
                            </button>
                          ) : (
                            <kbd>/</kbd>
                          )}
                        </div>
                        <select
                          className="filter-select"
                          aria-label="Filter by source"
                          value={filters.source}
                          onChange={(e) =>
                            updateFilter({ source: e.target.value })
                          }
                        >
                          <option value="">All sources</option>
                          {sourceNames.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                        <select
                          className="filter-select"
                          aria-label="Filter by record type"
                          value={filters.kind}
                          onChange={(e) =>
                            updateFilter({ kind: e.target.value })
                          }
                        >
                          <option value="">All record types</option>
                          {recordKinds.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                      {advanced && (
                        <div id="advanced-filters" className="advanced-filters">
                          <label>
                            Evidence status
                            <select
                              className="filter-select"
                              value={filters.evidence}
                              onChange={(e) =>
                                updateFilter({ evidence: e.target.value })
                              }
                            >
                              <option value="">All evidence states</option>
                              {evidenceNames.map((s) => (
                                <option key={s} value={s}>
                                  {evidenceLabels[s] || s}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Model release / report
                            <select
                              className="filter-select"
                              value={filters.release}
                              onChange={(e) =>
                                updateFilter({ release: e.target.value })
                              }
                            >
                              <option value="">All reports</option>
                              {atlas.releases.map((r) => (
                                <option key={r.name}>{r.name}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Evaluation facet
                            <select
                              className="filter-select"
                              value={filters.facet}
                              onChange={(e) =>
                                updateFilter({ facet: e.target.value })
                              }
                            >
                              <option value="">All evaluation facets</option>
                              {ontologyFacets.map((f) => (
                                <optgroup key={f.id} label={f.label}>
                                  {f.values.map((v) => (
                                    <option
                                      key={v.id}
                                      value={`${f.id}:${v.id}`}
                                    >
                                      {v.label}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                      {activeFilterCount > 0 && (
                        <div className="active-filters">
                          {Object.entries(filters)
                            .filter(([, v]) => Boolean(v))
                            .map(([key, value]) => (
                              <button
                                className="filter-chip"
                                key={key}
                                onClick={() =>
                                  updateFilter(
                                    key === "domain"
                                      ? { domain: "", leaf: "" }
                                      : key === "savedOnly"
                                        ? { savedOnly: false }
                                        : { [key]: "" },
                                  )
                                }
                              >
                                {key === "domain"
                                  ? domainFor(String(value))?.shortLabel ||
                                    "Unresolved"
                                  : key === "leaf"
                                    ? leafLabel(String(value))
                                    : key === "savedOnly"
                                      ? "Watchlist"
                                      : key === "cohort"
                                        ? `Scoped cohort (${
                                            String(value)
                                              .split(",")
                                              .filter((id) => byId.has(id))
                                              .length
                                          })`
                                        : String(value)}
                                <X size={10} />
                              </button>
                            ))}
                          <button className="text-button" onClick={reset}>
                            Clear all
                          </button>
                        </div>
                      )}
                      <div className="table-scroll">
                        <table className="benchmark-table">
                          <caption className="sr-only">
                            Benchmark catalog. Showing {rows.length} of{" "}
                            {filtered.length} matching records. Use row
                            checkboxes to compare.
                          </caption>
                          <thead>
                            <tr>
                              <th className="checkbox-col">
                                <span className="sr-only">Compare</span>
                                <GitCompareArrows size={12} />
                              </th>
                              <th>
                                <SortButton
                                  label="BENCHMARK"
                                  field="name"
                                  sort={sort}
                                  descending={descending}
                                  onSort={(s) => {
                                    setSort(s);
                                    setDescending(
                                      s === sort ? !descending : false,
                                    );
                                  }}
                                />
                              </th>
                              <th>CAPABILITY</th>
                              <th>
                                <SortButton
                                  label="EVIDENCE"
                                  field="evidence"
                                  sort={sort}
                                  descending={descending}
                                  onSort={(s) => {
                                    setSort(s);
                                    setDescending(
                                      s === sort ? !descending : false,
                                    );
                                  }}
                                />
                              </th>
                              <th>
                                <SortButton
                                  label="MENTIONS"
                                  field="mentions"
                                  sort={sort}
                                  descending={descending}
                                  onSort={(s) => {
                                    setSort(s);
                                    setDescending(
                                      s === sort ? !descending : true,
                                    );
                                  }}
                                />
                              </th>
                              <th>
                                <span className="sr-only">Inspect record</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((b) => (
                              <tr
                                key={b.id}
                                className={
                                  selected === b.id ? "selected-row" : ""
                                }
                                data-record-id={b.id}
                              >
                                <td>
                                  <input
                                    type="checkbox"
                                    aria-label={`Compare ${b.name}`}
                                    checked={compared.includes(b.id)}
                                    onChange={() => toggleCompare(b.id)}
                                  />
                                </td>
                                <td>
                                  <button
                                    className="benchmark-name"
                                    onClick={() => setSelected(b.id)}
                                  >
                                    {b.name}
                                    {saved.includes(b.id) && (
                                      <Bookmark size={10} fill="currentColor" />
                                    )}
                                  </button>
                                  <div className="benchmark-description">
                                    <span>{b.id}</span>
                                    <span>·</span>
                                    {b.source}
                                    <span className="record-kind">
                                      {b.kind}
                                    </span>
                                  </div>
                                </td>
                                <td>
                                  <button
                                    className="domain-badge"
                                    onClick={() =>
                                      chooseDomain(
                                        b.classification.primaryDomain,
                                      )
                                    }
                                  >
                                    <span
                                      className="legend-dot ev-ink"
                                      style={
                                        {
                                          "--ev-ink": domainColor(
                                            b.classification.primaryDomain,
                                          ),
                                          background: "var(--ev-ink-drawn)",
                                        } as CSSProperties
                                      }
                                    />
                                    {domainFor(b.classification.primaryDomain)
                                      ?.shortLabel || "Unresolved"}
                                  </button>
                                  {b.classification.domains.length > 1 && (
                                    <span
                                      className="cross-domain-count"
                                      title={b.classification.domains
                                        .map((id) => domainFor(id)?.label || id)
                                        .join(", ")}
                                    >
                                      +{b.classification.domains.length - 1}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <span
                                    className={`evidence-badge ${b.verification_status === "report-only" ? "warning" : b.verification_status === "page-retrieved" ? "verified" : "indexed"}`}
                                  >
                                    <span className="evidence-dot" />
                                    {evidenceLabels[b.verification_status]}
                                  </span>
                                </td>
                                <td>
                                  <span className="report-count">
                                    <span
                                      className="report-count-bar"
                                      style={{
                                        width: `${Math.min(30, b.release_appearances * 3)}px`,
                                      }}
                                    />
                                    {b.release_appearances || "—"}
                                  </span>
                                </td>
                                <td>
                                  <button
                                    className="row-action"
                                    aria-label={`Inspect details for ${b.name}`}
                                    onClick={() => setSelected(b.id)}
                                  >
                                    <ArrowUpRight size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {!rows.length && (
                        <div className="empty-state">
                          <Search size={25} />
                          <h3>No matching benchmarks</h3>
                          <p>Try a broader query or clear some filters.</p>
                          <button className="button small" onClick={reset}>
                            Reset filters
                          </button>
                        </div>
                      )}
                      <div className="table-footer">
                        <span aria-live="polite">
                          {filtered.length ? visiblePage * pageSize + 1 : 0}–
                          {Math.min(
                            (visiblePage + 1) * pageSize,
                            filtered.length,
                          )}{" "}
                          of <strong>{filtered.length}</strong> records
                        </span>
                        <div className="pagination">
                          <button
                            className="icon-button"
                            aria-label="Previous catalog page"
                            disabled={visiblePage === 0}
                            onClick={() => setPage((p) => Math.max(0, p - 1))}
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <span>
                            {visiblePage + 1} / {pages}
                          </span>
                          <button
                            className="icon-button"
                            aria-label="Next catalog page"
                            disabled={visiblePage >= pages - 1}
                            onClick={() => setPage(visiblePage + 1)}
                          >
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      </div>
                    </section>
                    <div className="catalog-footnote">
                      <ShieldCheck size={13} />
                      <span>
                        Records include benchmark versions, tracks, and
                        implementations. Counts describe the catalog, not model
                        performance.
                      </span>
                      <button onClick={() => go("evidence")}>
                        Read the methodology <ArrowUpRight size={11} />
                      </button>
                    </div>
                  </div>
                  {selectedItem ? (
                    <Inspector
                      item={selectedItem}
                      outsideCohort={!filtered.some((b) => b.id === selected)}
                      onShow={() =>
                        updateFilter({ ...emptyFilters, query: selected })
                      }
                      compared={compared.includes(selected)}
                      saved={saved.includes(selected)}
                      onCompare={() => toggleCompare(selected)}
                      onSave={() => toggleSave(selected)}
                      onClose={() => setSelected("")}
                      onLeaf={chooseLeaf}
                      onRelease={(name) => {
                        updateFilter({ release: name });
                        go("explore");
                      }}
                      onOpenScores={(sourceId, benchmarkId) =>
                        openScoreSource(sourceId, benchmarkId)
                      }
                    />
                  ) : (
                    <aside className="inspector panel overview-inspector">
                      <div className="panel-header">
                        <div>
                          <span className="panel-kicker">Distribution</span>
                          <h2 className="panel-title">Capability coverage</h2>
                        </div>
                      </div>
                      <MiniDomainBars
                        items={filtered}
                        onDomain={chooseDomain}
                        filters={filters}
                        saved={saved}
                      />
                      <p className="small-note">
                        Primary assignments partition the catalog. Select a
                        point or a table record to open its evidence inspector.
                      </p>
                    </aside>
                  )}
                </div>
              </>
            )}
            {view === "continuum" && (
              <ContinuumFrame
                embedded
                onOpenPost={openPost}
                onOpen={openDestination}
              />
            )}
            {view === "reviews" && <ReviewWorkspace />}
            {view === "live" && <LiveSources />}
            {frontierVisited && (
              <div hidden={view !== "frontier"}>
                <FrontierLab
                  onOpenModel={openScoreModel}
                  onOpenSource={openScoreSource}
                />
              </div>
            )}
            {view === "dashboard" && (
              <Overview
                onNavigate={(target) => go(target)}
                onOpenSource={openScoreSource}
                onOpenModel={openScoreModel}
                onDomain={chooseDomain}
                onOpenPost={openPost}
              />
            )}
            {view === "observatory" && (
              <div className="observatory-page">
                <KineticObservatory
                  embedded
                  onNavigate={(target) =>
                    go(target === "catalog" ? "explore" : "sources")
                  }
                  onInspect={(id) => {
                    setSelected(id);
                    updateFilter({ ...emptyFilters, query: id });
                    go("explore");
                  }}
                />
                <EvidenceStrata onSource={openScoreSource} />
              </div>
            )}
            {view === "journal" && (
              <Journal
                slug={post}
                titleRef={pageTitleRef}
                onOpenPost={openPost}
                onNavigate={(target) => go(target)}
                onOpenSource={openScoreSource}
                onOpenModel={openScoreModel}
                onOpen={openDestination}
              />
            )}
            {monitorVisited && (
              <div hidden={view !== "monitor"}>
                <AgentMonitor />
              </div>
            )}
            {view === "models" && <ModelWorkspace key={modelsRevision} />}
            {view === "model" && (
              <ModelCard
                key={cardModel}
                modelId={cardModel}
                titleRef={pageTitleRef}
                onOpenModelCard={openModelCard}
                onOpenScores={openScoreModel}
                onOpenSource={openScoreSource}
              />
            )}
            {view === "ontology" && (
              <OntologyView items={benchmarks} onLeaf={chooseLeaf} />
            )}
            {view === "releases" && (
              <>
                {/* Report coverage states its scope once, in its own
                    kicker with "Show all records"; a strip here repeated
                    it with a second reset. */}
                <ReleaseMatrix
                  items={filtered}
                  selectedReleases={selectedReleases}
                  onToggleRelease={(name) => {
                    // The notice is a side effect, so it runs here, once,
                    // and never inside the state updater (which React may
                    // call twice).
                    if (
                      !selectedReleases.includes(name) &&
                      selectedReleases.length >= 4
                    ) {
                      notify(
                        "Compare up to 4 report groups. Deselect one to add another.",
                      );
                      return;
                    }
                    setSelectedReleases((curr) =>
                      curr.includes(name)
                        ? curr.filter((n) => n !== name)
                        : [...curr, name],
                    );
                  }}
                  filters={filters}
                  total={benchmarks.length}
                  onShowAll={reset}
                  onOpenScores={(sourceId) => openScoreSource(sourceId)}
                  onCell={(release, domain) => {
                    const cohort =
                      filterBenchmarks(filtered, {
                        ...emptyFilters,
                        release,
                        domain,
                      })
                        .map((b) => b.id)
                        .join(",") || "none";
                    updateFilter({ release, domain, cohort });
                    go("explore");
                  }}
                />
              </>
            )}
            {view === "sources" && (
              <SourcesView
                onSource={(source) => {
                  reset();
                  updateFilter({ source });
                  go("explore");
                }}
              />
            )}
            {view === "evidence" && <EvidenceView />}
            {(view === "lineage" || view === "launches") && (
              // A lazy view says it is loading in words; the spinner glyph
              // beside them is decoration and holds still under reduced
              // motion.
              <Suspense
                fallback={
                  <p className="cs-loading" role="status">
                    <span className="cs-spinner" aria-hidden="true" /> Loading{" "}
                    {views.find((item) => item.id === view)?.label}
                  </p>
                }
              >
                {view === "lineage" ? (
                  <BenchmarkGraphView onNavigate={(target) => go(target)} />
                ) : (
                  <ModelReleasesView onNavigate={(target) => go(target)} />
                )}
              </Suspense>
            )}
            {view === "compare" && (
              <ComparisonView
                items={compared
                  .map((id) => byId.get(id))
                  .filter((b): b is Benchmark => Boolean(b))}
                onRemove={(id) => toggleCompare(id)}
                onInspect={(id) => {
                  setSelected(id);
                  go("explore");
                }}
              />
            )}
            <footer className="workspace-footer">
              <FrameLine
                className="footer-frame"
                label={`UniBench :: ${benchmarks.length} records :: ontology ${ontologyVersion} :: snapshot ${formatDay(String(atlas.stats.snapshot_date))}`}
              />
              <span>
                UniBench <span>·</span> Evidence workspace for frontier AI
                benchmarks
              </span>
              <span>
                Acquired snapshots <span>·</span> Ontology {ontologyVersion}{" "}
                <span>·</span> Local
              </span>
            </footer>
          </main>
        </div>
      </div>
      {/* The mission ticker repeats the status pill and the place, with the
          real scroll progress; CSS hides it under 1,100px and while a
          dialog is open, and it steps aside while the tray holds items. */}
      {view !== "continuum" && (
        <Ticker
          key={placeKey}
          status={`${statusLabel} · ${statusValue}`}
          place={placeLabel}
          hidden={compared.length > 0}
        />
      )}
      <CompareTray
        compared={compared}
        view={view}
        onRemove={toggleCompare}
        onClear={() => setCompared([])}
        onOpen={() => go("compare")}
      />
      <CommandPalette
        open={paletteOpen}
        views={views}
        onClose={() => setPaletteOpen(false)}
        onAction={runPaletteAction}
      />
      <dialog
        ref={modalRef}
        className="modal native-dialog"
        aria-labelledby="modal-title"
        onCancel={(e) => {
          e.preventDefault();
          setModal(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const r = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom
            )
              setModal(null);
          }
        }}
      >
        <div className="modal-header">
          <FrameLine
            className="modal-frame"
            label={`UniBench :: ${modal === "export" ? "Export" : "Help & shortcuts"}`}
          />
          <h2 id="modal-title">
            {modal === "export" ? "Export your research" : "Help & shortcuts"}
          </h2>
          <button
            className="icon-button"
            aria-label="Close dialog"
            onClick={() => setModal(null)}
          >
            <X size={17} />
          </button>
        </div>
        {modal === "export" ? (
          <div className="modal-body">
            <p>
              Export <strong>{filtered.length} matching records</strong> with
              their source URLs, original fields, and ontology assignments.
            </p>
            <div className="export-options">
              <button onClick={() => exportRows("json")}>
                <Braces size={25} />
                <strong>Structured JSON</strong>
                <span>
                  Full records, ontology assignments, and linked report
                  mentions.
                </span>
                <ArrowDownToLine size={17} />
              </button>
              <button onClick={() => exportRows("csv")}>
                <Database size={25} />
                <strong>Spreadsheet CSV</strong>
                <span>
                  Flat benchmark directory with classifications and evidence
                  links.
                </span>
                <ArrowDownToLine size={17} />
              </button>
            </div>
            <p className="small-note">
              Snapshot: September 6, 2026. Classification: inferred. No numeric
              model scores in this source.
            </p>
          </div>
        ) : (
          <div className="modal-body help-content">
            <p>
              UniBench keeps frontier benchmark results attached to their
              evidence: the report, version, configuration, unit and gaps behind
              every number. Start on the Overview, search everything, or read
              the five-minute guide.
            </p>
            <table className="help-shortcuts cs-table">
              <caption className="sr-only">Keyboard shortcuts</caption>
              <tbody>
                {(
                  [
                    [
                      "⌘ K",
                      "Search everything: workspaces, Pulse chapters, reports, models, Journal posts and benchmarks",
                    ],
                    ["/", "Search the benchmark catalog"],
                    ["?", "Open this guide"],
                    ["Esc", "Close a dialog or menu"],
                  ] as const
                ).map(([key, action]) => (
                  <tr key={key}>
                    <th scope="row">
                      <kbd>{key}</kbd>
                    </th>
                    <td>{action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3>Where things live</h3>
            {navigationGroups.map((group) => (
              <p key={group.label}>
                <strong>{group.label}:</strong>{" "}
                {group.ids
                  .map((id) => views.find((item) => item.id === id)?.label)
                  .join(", ")}
                .
              </p>
            ))}
            <p>
              <strong>Catalog:</strong> {domains.length} domains,{" "}
              {capabilityCount} capabilities, a watchlist saved in this browser,
              and comparison of up to 6 records.
            </p>
            <p className="small-note">
              Scores are publisher-reported and never averaged across
              benchmarks. Coverage counts measure captured report mentions; they
              do not rank model performance.
            </p>
            {supportUrl && (
              <p className="help-support">
                UniBench is free to use. If it saves you time, you can{" "}
                <a href={supportUrl} target="_blank" rel="noopener noreferrer">
                  buy us a coffee
                  <span className="sr-only"> ({supportNote})</span>
                </a>
                .
              </p>
            )}
            <div className="help-actions">
              <button
                className="button"
                onClick={() => {
                  setModal(null);
                  openPost("start-here");
                }}
              >
                <BookOpenText size={16} /> Read the five-minute guide
              </button>
              <button className="button primary" onClick={() => setModal(null)}>
                Start exploring <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}
      </dialog>
      {toast && (
        <div
          className="toast"
          role="status"
          data-leaving={toastLeaving ? "" : undefined}
        >
          <FrameLine className="toast-frame" label="Notice" />
          <Check size={15} />
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToastLeaving(true)}
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The cosmic kit on one page, for cosmic-kit.spec.ts (dev only, behind
 * ?csKit=1). Every figure is a fixed fixture value said in words beside
 * it; nothing here ships.
 */
function CosmicKitFixture() {
  const [locked, setLocked] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [cleared, setCleared] = useState(0);
  return (
    <section
      className="cs-kit-fixture"
      data-testid="cs-kit"
      aria-label="Cosmic kit"
      style={{
        display: "grid",
        // One column no wider than the page: a frame line clips inside it.
        gridTemplateColumns: "minmax(0, 1fr)",
        gap: 24,
        marginBottom: 48,
      }}
    >
      <div data-testid="kit-frame">
        <FrameLine label="Kit :: frame line :: 527 records" />
        <FrameLine
          className="kit-long"
          label="Kit :: a frame line whose label is long enough to clip at three hundred and twenty pixels wide"
        />
        <p>Frame lines: 527 records.</p>
      </div>
      <div
        data-testid="kit-lcd"
        style={{ display: "flex", flexWrap: "wrap", gap: 24 }}
      >
        <LcdMeter value={12} max={36} words="12 of 36 dated" />
        <LcdMeter value={0} max={36} words="0 of 36 dated" />
        <LcdMeter value={null} max={36} words="Not counted: no dates checked" />
      </div>
      <div data-testid="kit-numeral">
        <PixelNumeral value={7} />
        <PixelNumeral value={42} />
        <PixelNumeral value={123456} />
      </div>
      <div
        data-testid="kit-lock"
        className="cs-kit-lock"
        style={{ position: "relative", padding: 16, justifySelf: "start" }}
        onPointerLeave={() => setLocked(null)}
      >
        <button
          type="button"
          className="cs-button"
          onFocus={(e) => setLocked(boxIn(e.currentTarget))}
          onBlur={() => setLocked(null)}
          onPointerEnter={(e) => setLocked(boxIn(e.currentTarget))}
        >
          Lock target
        </button>
        <TargetLock box={locked} />
      </div>
      <div data-testid="kit-coverage">
        <CoverageStrip
          label="Dated"
          count={36}
          total={81}
          words="identities have a confirmed release date"
          window="Surveyed Jan 2023 → Oct 2026"
          notSurveyed={["Mistral AI", "MiniMax"]}
          unverified={12}
        />
      </div>
      <div data-testid="kit-empty">
        <EmptyPanel
          frame="No match"
          reason={`No benchmark matches 'xyz'. Cleared ${cleared} times.`}
          action={{
            label: "Clear filters",
            onClick: () => setCleared((n) => n + 1),
          }}
        />
        <LoadingPanel words="Loading Benchmark graph" />
      </div>
      <div data-testid="kit-sections">
        <SectionRail
          label="Kit sections"
          sections={[
            { id: "kit-one", label: "Kit one" },
            { id: "kit-two", label: "Kit two" },
          ]}
        />
        <section id="kit-one" data-cs-scene="">
          <h2 className="cs-display cs-h2" data-cs-heading="">
            Kit one
          </h2>
        </section>
        <section id="kit-two" data-cs-scene="">
          <h2 className="cs-display cs-h2" data-cs-heading="">
            Kit two
          </h2>
        </section>
      </div>
    </section>
  );
}

/** A control's box in its positioned parent's coordinates. */
function boxIn(el: HTMLElement) {
  return {
    x: el.offsetLeft,
    y: el.offsetTop,
    width: el.offsetWidth,
    height: el.offsetHeight,
  };
}

function Stat({
  value,
  label,
  detail,
  accent = false,
  icon: Icon,
}: {
  value: string;
  label: string;
  detail: string;
  accent?: boolean;
  /** Optional: the catalog's snapshot line is words and figures only. */
  icon?: LucideIcon;
}) {
  return (
    <div className={`stat ${accent ? "stat-accent" : ""}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && <Icon size={14} />}
      </div>
      <CountValue className="stat-value" value={value} />
      <div className="stat-detail">{detail}</div>
    </div>
  );
}
function SortButton({
  label,
  field,
  sort,
  descending,
  onSort,
}: {
  label: string;
  field: Sort;
  sort: Sort;
  descending: boolean;
  onSort: (s: Sort) => void;
}) {
  return (
    <button
      className="sort-button"
      onClick={() => onSort(field)}
      aria-label={`Sort by ${label.toLowerCase()}${sort === field ? (descending ? ", descending" : ", ascending") : ""}`}
    >
      {label}
      <ChevronDown
        size={10}
        style={{
          opacity: sort === field ? 1 : 0.4,
          transform: sort === field && !descending ? "rotate(180deg)" : "",
        }}
      />
    </button>
  );
}
export default App;
