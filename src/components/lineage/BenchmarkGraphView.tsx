import { flushSync } from "react-dom";
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
// The view's own sheet; it pulls in the page sheet (src/cosmic/pages/
// lineage.css) with @import, so the two ship as one lazy stylesheet.
import "./lineage-view.css";
import { domains } from "../../data/ontology";
import { atlas, downloadFile } from "../../lib/catalog";
import { useReducedMotion } from "../../lib/motion";
import {
  FAMILIES_CSV_NAME,
  familiesCsv,
  familyRows,
  familySummary,
  lineageGraph,
  lineageGraphReady,
  lineageGraphStep,
  type LineageGraph,
} from "../../lib/benchmarkGraph";
import {
  MIN_GRAPH_PX,
  labelBucket,
  labelBuild,
  universeBuild,
  type LabelLayout,
  type UniverseLayout,
} from "../../lib/lineageLayout";
import { ChapterRail } from "./ChapterRail";
import { FamilyTable } from "./FamilyTable";
import {
  afterFirstFrame,
  clearLevel,
  readLevel,
  SliceQueue,
  writeLevel,
  type Level,
} from "./lineageState";
import { ReleaseDates } from "./ReleaseDates";
import { ReportFirsts } from "./ReportFirsts";
import { UniverseChapter, type UniverseState } from "./Universe";
import { VersionTimeline } from "./VersionTimeline";
import { exportedWords, statusLine } from "./words";

/*
 * Benchmark graph (view=lineage; rebuilt SPEC §3.2, U16): catalog records
 * under their benchmark families and capability domains, each family's
 * versions linked in version-number order, on a release timeline that keeps
 * every date's status, with charts, a keyboard path, a CSV export and a
 * table or list for everything drawn.
 *
 * It arrives cheaply (C-12). The first commit holds the status line, the
 * five chapters with their frames and headings (counts from families.json
 * alone: `familySummary`), the graph's frame at its final size saying in
 * words that it is being prepared, and the family table's first 40 rows;
 * it forces no layout of its own. Then, a moment after the first frame has
 * painted, in short slices (lineageState.ts): the graph is derived a step at
 * a time; the Universe is laid out one sector per step and its labels placed
 * for the drawn width; the graph is drawn and becomes focusable in one
 * commit; chapters 02-04 derive (one coming within 1.5 viewports goes
 * first); the table's other rows arrive in chunks of 80; the release
 * timeline's own table and undated lists fill their closed disclosures.
 * When every slice has run the root carries data-stage="complete".
 */

const FIRST_ROWS = 40;
const ROW_CHUNK = 80;
const OUTLINE_FIRST = 40;
/** How long the slices wait after the first frame (ms), unless deep-linked. */
const START_DELAY_MS = 200;

type ChapterKey = "versions" | "dates" | "reports";
const CHAPTER_IDS: Record<ChapterKey, string> = {
  versions: "lg-ch-versions",
  dates: "lg-ch-dates",
  reports: "lg-ch-reports",
};
const SECTIONS = [
  { id: "lg-ch-universe", label: "Universe" },
  { id: "lg-ch-versions", label: "Version families on the release timeline" },
  { id: "lg-ch-dates", label: "Release dates" },
  { id: "lg-ch-reports", label: "First named in a report" },
  { id: "lg-ch-every", label: "Every family" },
];

const shortNames = new Map<string, string>([
  ...domains.map((d) => [d.id, d.shortLabel] as [string, string]),
  ["unresolved", "Not yet placed"],
]);

/**
 * Whether the chapters' content box is under 700 px, before the view has
 * laid out: App's main column is (the loading line stood in it), and the
 * view's own boxes take from it the rail gutter .lineage keeps at 1240 px and
 * wider and the 24 px the sizer keeps each side (lineage-view.css). Null
 * without a main column; a wrong guess is corrected before the first paint.
 */
function estimateNarrow(): boolean | null {
  const main = document.getElementById("main-content");
  if (!main) return null;
  const style = getComputedStyle(main);
  const content =
    main.clientWidth -
    parseFloat(style.paddingLeft) -
    parseFloat(style.paddingRight);
  const gutter = window.matchMedia("(min-width: 1240px)").matches ? 40 : 0;
  return content - gutter - 48 < MIN_GRAPH_PX;
}

export default function BenchmarkGraphView({
  onNavigate: _onNavigate,
  onInspect,
}: {
  onNavigate: (view: "explore") => void;
  /**
   * Opens the catalog inspector on a record in place (pin request P-U16-4
   * on App's render site). Until App passes it, a record link is a plain
   * link that opens the catalog on the record by its URL.
   */
  onInspect?: (recordId: string) => void;
}) {
  const summary = familySummary();
  const known = useMemo(() => {
    const domainOf = new Map(summary.rows.map((r) => [r.id, r.domain]));
    return {
      families: new Set(summary.rows.map((r) => r.id)),
      domains: new Set(
        summary.domains.filter((d) => d.families > 0).map((d) => d.id),
      ),
      domainOf: (family: string) => domainOf.get(family) ?? null,
    };
  }, [summary]);
  const reduced = useReducedMotion();
  const [level, setLevel] = useState<Level>(() =>
    readLevel(location.search, known),
  );
  const [deepLinked] = useState(() => level.kind !== "universe");
  const [graph, setGraph] = useState<LineageGraph | null>(() =>
    lineageGraphReady() ? lineageGraph() : null,
  );
  const [universe, setUniverse] = useState<UniverseState | null>(null);
  const [narrow, setNarrow] = useState<boolean | null>(estimateNarrow);
  const [rows, setRows] = useState(FIRST_ROWS);
  const [chapters, setChapters] = useState<Record<ChapterKey, boolean>>({
    versions: false,
    dates: false,
    reports: false,
  });
  const [dateLists, setDateLists] = useState(false);
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  const [exported, setExported] = useState("");
  const [bucket, setBucket] = useState(0);
  const sizer = useRef<HTMLDivElement>(null);
  const queue = useRef<SliceQueue | null>(null);
  const layoutRef = useRef<UniverseLayout | null>(null);
  const scrollToFrame = useRef(false);

  const settle = useCallback((key: string) => {
    setSettled((done) => (done.has(key) ? done : new Set(done).add(key)));
  }, []);
  const settleEvery = useCallback(() => settle("every"), [settle]);
  const settleVersions = useCallback(() => settle("versions"), [settle]);
  const settleDates = useCallback(() => settle("dates"), [settle]);
  const settleReports = useCallback(() => settle("reports"), [settle]);
  const settleOutline = useCallback(() => settle("outline"), [settle]);

  // The view's width: below 700 px of container, chapter 01 is the outline
  // list and the family table is not in the DOM. The first render takes App's
  // main column as already laid out (estimateNarrow); the sizer's first
  // report, after the browser's own layout and before the first paint,
  // corrects a wrong guess in that same frame; later changes switch in a
  // transition. No layout is forced at mount.
  useLayoutEffect(() => {
    const el = sizer.current;
    if (!el) return;
    let first = true;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (!width) return;
      const next = width < MIN_GRAPH_PX;
      if (first) flushSync(() => setNarrow(next));
      else startTransition(() => setNarrow(next));
      first = false;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The export listener, and App told it is there (and when it goes). It
  // comes first, so App enables the action before any slice runs.
  useEffect(() => {
    const onExport = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== "lineage") return;
      const familyList = familyRows(lineageGraph());
      downloadFile(FAMILIES_CSV_NAME, familiesCsv(familyList), "text/csv");
      const words = exportedWords(familyList.length);
      // The same words again are announced again.
      setExported("");
      window.requestAnimationFrame(() => setExported(words));
    };
    window.addEventListener("unibench:export", onExport);
    window.dispatchEvent(
      new CustomEvent("unibench:export-ready", { detail: "lineage" }),
    );
    return () => {
      window.removeEventListener("unibench:export", onExport);
      window.dispatchEvent(
        new CustomEvent("unibench:export-gone", { detail: "lineage" }),
      );
    };
  }, []);

  // The slice queue: the first job derives the graph, a short step at a
  // time. The slices start a moment after the view's first frame has
  // painted, once the page is idle: the reader's first action on the header
  // or the table (and App's own update for the export action) is answered
  // before any of this work. A deep link starts at once: its dossier waits
  // on the graph.
  useEffect(() => {
    const q = new SliceQueue(() => undefined);
    queue.current = q;
    q.add(
      "graph",
      () => {
        if (!lineageGraphStep()) return false;
        const g = lineageGraph();
        startTransition(() => setGraph(g));
      },
      true,
    );
    const cancelStart = afterFirstFrame(
      () => q.start(),
      deepLinked ? 0 : START_DELAY_MS,
    );
    return () => {
      cancelStart();
      q.stop();
      queue.current = null;
    };
  }, [deepLinked]);

  // Then the Universe, one sector per slice: it is the chapter on screen,
  // so nothing below the fold is queued ahead of it.
  useEffect(() => {
    const q = queue.current;
    if (!q || !graph || narrow !== false || layoutRef.current) return;
    const build = universeBuild(graph);
    build.steps.forEach((step, i) => q.add(`layout:${i}`, step.run));
    q.add("layout", () => {
      layoutRef.current = build.result();
    });
  }, [graph, narrow]);

  // Then its labels for the drawn width, and the graph in one commit.
  useEffect(() => {
    const q = queue.current;
    if (!q || !graph || narrow !== false || !bucket) return;
    if (universe?.labels.bucket === bucket) return;
    const names = new Map(graph.families.map((f) => [f.id, f.label]));
    q.add(`labels:${bucket}`, () => {
      const layout = layoutRef.current;
      if (!layout) return;
      const build = labelBuild(layout, names, bucket, shortNames);
      // The label steps go first: the graph is the chapter on screen.
      const keys = build.steps.map((_, i) => `labels:${bucket}:${i}`);
      q.addFront(
        `labels:${bucket}:done`,
        () => {
          const labels: LabelLayout = build.result();
          startTransition(() => setUniverse({ layout, labels }));
        },
        true,
      );
      [...build.steps]
        .reverse()
        .forEach((step, i) => q.addFront(keys[keys.length - 1 - i], step));
    });
  }, [graph, narrow, bucket, universe]);
  useEffect(() => {
    if (universe) settle("universe");
  }, [universe, settle]);

  // Once chapter 01 stands (the graph drawn, or the outline below 700 px):
  // chapters 02-04 in page order, a chapter coming within 1.5 viewports
  // first, then the family table's other rows in chunks, then the release
  // timeline's own table and undated lists (closed disclosures).
  const below =
    !!graph && (narrow === true || (narrow === false && !!universe));
  useEffect(() => {
    const q = queue.current;
    if (!q || !below) return;
    for (const key of Object.keys(CHAPTER_IDS) as ChapterKey[])
      q.add(
        `chapter:${key}`,
        () =>
          startTransition(() =>
            setChapters((c) => (c[key] ? c : { ...c, [key]: true })),
          ),
        true,
      );
    if (narrow === false)
      for (
        let n = FIRST_ROWS + ROW_CHUNK;
        n - ROW_CHUNK < summary.rows.length;
        n += ROW_CHUNK
      ) {
        const target = Math.min(n, summary.rows.length);
        q.add(
          `rows:${target}`,
          () =>
            startTransition(() => setRows((count) => Math.max(count, target))),
          true,
        );
      }
    q.add("dates:lists", () => startTransition(() => setDateLists(true)), true);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            const key = (Object.keys(CHAPTER_IDS) as ChapterKey[]).find(
              (k) => CHAPTER_IDS[k] === entry.target.id,
            );
            if (key) q.first(`chapter:${key}`);
          }
      },
      { rootMargin: "150% 0px" },
    );
    for (const id of Object.values(CHAPTER_IDS)) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [below, narrow, summary.rows.length]);

  // A rail jump prepares its chapter (and those above it) before it scrolls.
  const onJump = useCallback((id: string) => {
    const q = queue.current;
    if (!q) return;
    q.runNow("graph");
    const order: ChapterKey[] = ["versions", "dates", "reports"];
    const upTo = order.findIndex((k) => CHAPTER_IDS[k] === id);
    for (const key of order.slice(0, upTo < 0 ? order.length : upTo + 1)) {
      q.runNow(`chapter:${key}`);
      // Not queued yet (the Universe is still being laid out): now anyway.
      setChapters((c) => (c[key] ? c : { ...c, [key]: true }));
    }
  }, []);

  // The level lives in the URL; leaving the view removes it.
  useEffect(() => () => clearLevel(), []);
  const onLevel = useCallback((next: Level) => {
    setLevel(next);
    writeLevel(next);
  }, []);
  const openFamily = useCallback(
    (id: string) => {
      scrollToFrame.current = true;
      queue.current?.runNow("graph");
      onLevel({ kind: "family", family: id });
    },
    [onLevel],
  );
  useLayoutEffect(() => {
    if (!scrollToFrame.current) return;
    scrollToFrame.current = false;
    const chapter = document.getElementById("lg-ch-universe");
    const target = chapter?.querySelector(".lg-frame") ?? chapter;
    if (target)
      window.scrollTo({
        top: target.getBoundingClientRect().top + window.scrollY - 76,
        behavior: "auto",
      });
  }, [level]);
  const onFrameWidth = useCallback((px: number) => {
    setBucket(labelBucket(Math.max(px, MIN_GRAPH_PX)));
  }, []);
  const onOpenRecord = useCallback(
    (recordId: string, event?: { preventDefault(): void }) => {
      if (!onInspect) return; // the link's own ?view=explore&selected=<id>
      event?.preventDefault();
      onInspect(recordId);
    },
    [onInspect],
  );
  const onOpenReview = useCallback(
    (record: string, event?: { preventDefault(): void }) => {
      event?.preventDefault();
      window.dispatchEvent(
        new CustomEvent("unibench:open-destination", {
          detail: {
            view: "reviews",
            label: "Benchmark intelligence",
            params: { review: record },
          },
        }),
      );
    },
    [],
  );

  const releaseWords = useMemo(
    () => new Map(summary.rows.map((r) => [r.id, r.release.words])),
    [summary],
  );
  const colors = useMemo(
    () => new Map(summary.domains.map((d) => [d.id, d.color])),
    [summary],
  );
  const domainLabel = useMemo(
    () => new Map(summary.domains.map((d) => [d.id, d.label])),
    [summary],
  );
  const required =
    narrow === false
      ? ["universe", "every", "versions", "dates", "reports"]
      : ["outline", "versions", "dates", "reports"];
  const complete = narrow !== null && required.every((key) => settled.has(key));
  const snapshot = String(atlas.stats.snapshot_date ?? "") || null;

  return (
    <div className="lineage" data-stage={complete ? "complete" : "staging"}>
      <div className="lg-sizer" ref={sizer} aria-hidden="true" />
      <p className="lg-status" role="note">
        {statusLine(snapshot, summary.historyImportedAt)}
      </p>
      <p className="lg-export-status" role="status">
        {exported}
      </p>
      <UniverseChapter
        summary={summary}
        graph={graph}
        universe={universe}
        narrow={narrow}
        level={level}
        onLevel={onLevel}
        onFrameWidth={onFrameWidth}
        deepLinked={deepLinked}
        releaseWords={releaseWords}
        onOpenRecord={onOpenRecord}
        onOpenReview={onOpenReview}
        outlineCount={OUTLINE_FIRST}
        onOutlineSettled={settleOutline}
      />
      <VersionTimeline
        graph={chapters.versions ? graph : null}
        summary={summary}
        colors={colors}
        onOpenFamily={openFamily}
        onSettled={settleVersions}
      />
      <ReleaseDates
        summary={summary}
        colors={colors}
        domainLabel={domainLabel}
        ready={chapters.dates}
        lists={dateLists}
        onOpenFamily={openFamily}
        onSettled={settleDates}
      />
      <ReportFirsts
        graph={chapters.reports ? graph : null}
        onSettled={settleReports}
      />
      <FamilyTable
        summary={summary}
        graph={graph}
        count={rows}
        narrow={narrow}
        onOpenFamily={openFamily}
        onSettled={settleEvery}
      />
      <ChapterRail
        sections={SECTIONS}
        label="Benchmark graph chapters"
        className="lg-rail"
        reduced={reduced}
        onJump={onJump}
      />
    </div>
  );
}
