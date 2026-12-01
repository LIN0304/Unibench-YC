/*
 * The Benchmark graph's place (which level is open) in the URL, and the
 * idle slices its staged arrival runs in (rebuilt SPEC §3.2, C-12).
 *
 * Levels: L0 the Universe; L1 a domain's board (`domain=<id>`); L2 a
 * family's dossier (`family=<id>`). Going back from a dossier to its board
 * keeps `family=` beside `domain=` (the row the reader came from, which the
 * board focuses); "Back to Universe" drops both. App keeps parameters it
 * does not know, so the view writes its own and removes them when it leaves.
 */

export type Level =
  | {
      kind: "universe";
      /** The target to focus on arrival ("domain:agents"). */ focus?: string;
    }
  | {
      kind: "domain";
      domain: string;
      /** The family row to focus. */ focus?: string;
    }
  | { kind: "family"; family: string };

/** The level a URL asks for; unknown ids fall back to the Universe. */
export function readLevel(
  search: string,
  known: {
    families: Set<string>;
    domains: Set<string>;
    domainOf: (family: string) => string | null;
  },
): Level {
  const params = new URLSearchParams(search);
  const family = params.get("family");
  const domain = params.get("domain");
  if (domain && known.domains.has(domain))
    return {
      kind: "domain",
      domain,
      focus:
        family &&
        known.families.has(family) &&
        known.domainOf(family) === domain
          ? family
          : undefined,
    };
  if (family && known.families.has(family)) return { kind: "family", family };
  return { kind: "universe" };
}

/** Writes the level into the URL in place (no new history entry). */
export function writeLevel(level: Level): void {
  const params = new URLSearchParams(location.search);
  if (params.get("view") !== "lineage") return;
  params.delete("family");
  params.delete("domain");
  if (level.kind === "domain") {
    params.set("domain", level.domain);
    if (level.focus) params.set("family", level.focus);
  }
  if (level.kind === "family") params.set("family", level.family);
  const next = `${location.pathname}?${params}${location.hash}`;
  if (next !== `${location.pathname}${location.search}${location.hash}`)
    history.replaceState(history.state, "", next);
}

/** Removes the view's own parameters (on leaving the view). */
export function clearLevel(): void {
  const params = new URLSearchParams(location.search);
  if (!params.has("family") && !params.has("domain")) return;
  params.delete("family");
  params.delete("domain");
  history.replaceState(
    history.state,
    "",
    `${location.pathname}?${params}${location.hash}`,
  );
}

type SchedulerWindow = Window & {
  scheduler?: {
    postTask?: (
      cb: () => void,
      options: { priority: "background"; signal: AbortSignal },
    ) => Promise<unknown>;
  };
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/**
 * Runs `fn` in a task of its own once the page has nothing more urgent to
 * do: a background task where the browser schedules them
 * (`scheduler.postTask`), which waits behind React's renders and commits,
 * input and frames but not for an idle period, so a chain of short jobs is
 * not paced at one per 50 ms idle period; else an idle callback with a
 * deadline. Returns a cancel function.
 */
export function idle(fn: () => void, timeout = 80): () => void {
  const w = window as SchedulerWindow;
  if (w.scheduler?.postTask) {
    const controller = new AbortController();
    w.scheduler
      .postTask(fn, { priority: "background", signal: controller.signal })
      .catch(() => undefined);
    return () => controller.abort();
  }
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(fn, { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, 1);
  return () => window.clearTimeout(id);
}

/**
 * Runs `fn` once the view's first frame has painted, `delay` ms have passed
 * and the page is idle (an idle callback, at the latest `timeout` ms later):
 * the reader's first action on the page (and App's own updates) goes before
 * the first slice. Returns a cancel function.
 */
export function afterFirstFrame(
  fn: () => void,
  delay = 0,
  timeout = 120,
): () => void {
  const w = window as SchedulerWindow;
  let cancelLater: (() => void) | null = null;
  const whenIdle = () => {
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(fn, { timeout });
      cancelLater = () => w.cancelIdleCallback?.(id);
    } else {
      const id = window.setTimeout(fn, 0);
      cancelLater = () => window.clearTimeout(id);
    }
  };
  const frame = window.requestAnimationFrame(() => {
    if (delay <= 0) return whenIdle();
    const id = window.setTimeout(whenIdle, delay);
    cancelLater = () => window.clearTimeout(id);
  });
  return () => {
    window.cancelAnimationFrame(frame);
    cancelLater?.();
  };
}

/**
 * Work one slice may do before it yields (ms): short, so a key press, a
 * click or any other task waits a few milliseconds at most while the view
 * is still being prepared.
 */
const SLICE_MS = 6;

/**
 * A job: `run` returns false when it has more to do (it keeps its place at
 * the front and runs again, in this slice while time is left or in the
 * next); anything else means it is done.
 */
type Job = { key: string; run: () => boolean | void; commits: boolean };

/**
 * A queue of jobs run in slices, in order; `first` jumps a job to the front
 * (a deep link or a chapter scrolled near asks for its own data first). A
 * slice runs jobs that only compute until it has worked `SLICE_MS`; a job
 * that hands React a render (`commits`) ends its slice once it is done, so
 * React renders and commits it before the next job runs, and each commit is
 * its own task. Nothing runs before `start()`.
 */
export class SliceQueue {
  private jobs: Job[] = [];
  private cancel: (() => void) | null = null;
  private done = new Set<string>();
  private started = false;
  constructor(private onDrain: () => void) {}

  add(key: string, run: () => boolean | void, commits = false) {
    if (this.done.has(key) || this.jobs.some((j) => j.key === key)) return;
    this.jobs.push({ key, run, commits });
    this.pump();
  }

  /** Queues a job at the front (the next slice runs it). */
  addFront(key: string, run: () => boolean | void, commits = false) {
    if (this.done.has(key) || this.jobs.some((j) => j.key === key)) return;
    this.jobs.unshift({ key, run, commits });
    this.pump();
  }

  /** Lets the slices run (after the view's first frame). */
  start() {
    this.started = true;
    this.pump();
  }

  first(key: string) {
    const i = this.jobs.findIndex((j) => j.key === key);
    if (i > 0) this.jobs.unshift(...this.jobs.splice(i, 1));
  }

  has(key: string) {
    return this.done.has(key);
  }

  /** Runs a queued job now, to the end (an export or a click that needs its data). */
  runNow(key: string) {
    const i = this.jobs.findIndex((j) => j.key === key);
    if (i < 0) return;
    const [job] = this.jobs.splice(i, 1);
    this.done.add(job.key);
    while (job.run() === false);
  }

  private pump() {
    if (this.cancel || !this.started || !this.jobs.length) return;
    this.cancel = idle(() => {
      this.cancel = null;
      const until = performance.now() + SLICE_MS;
      for (let job = this.jobs[0]; job; job = this.jobs[0]) {
        const finished = job.run() !== false;
        if (finished) {
          // A job may have queued others at the front while it ran.
          this.jobs.splice(this.jobs.indexOf(job), 1);
          this.done.add(job.key);
        }
        if ((finished && job.commits) || performance.now() >= until) break;
      }
      if (this.jobs.length) this.pump();
      else this.onDrain();
    });
  }

  stop() {
    this.cancel?.();
    this.cancel = null;
    this.jobs = [];
  }
}
