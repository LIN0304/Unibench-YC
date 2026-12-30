import { useEffect, useRef, useState } from "react";
import type { FigureDestination } from "../../lib/journalFigures";
import { pressable } from "../../cosmic/press";
import { useReducedMotion } from "../../lib/motion";
import { pulseHashState } from "../../lib/pulse";
import type { PulseAction } from "../../lib/pulseGuide";
import { BrandMark } from "../BrandMark";
import { PulseGuide } from "./PulseGuide";
import "./continuum.css";

/** Whether the chapter guide is open, remembered in this browser. */
const GUIDE_KEY = "unibench.pulse.guide.v1";
/**
 * Below this host width the guide covers the story instead of sitting beside
 * it (the `pulse-host` container query in continuum.css).
 */
const DOCKED = 1061;
/**
 * The longest a closed guide stays on screen while it leaves. The guide is
 * closed from the first moment; its exit (continuum.css
 * `.pg-dock[data-state="closing"]`, 200ms) removes it when it ends, and this
 * timer removes it anyway if the exit never gets to run — a tab that stops
 * painting, or a first frame held up by the story re-laying itself out.
 */
const GUIDE_EXIT_LIMIT_MS = 700;

function initialGuide() {
  try {
    const saved = localStorage.getItem(GUIDE_KEY);
    if (saved === "open" || saved === "closed") return saved === "open";
  } catch {
    /* Private storage: fall back to the width. */
  }
  // Open by default only where the story keeps its full layout beside it.
  return window.innerWidth >= 1600;
}
function rememberGuide(open: boolean) {
  try {
    localStorage.setItem(GUIDE_KEY, open ? "open" : "closed");
  } catch {
    /* The choice still applies to this visit. */
  }
}
const frameElement = () =>
  document.querySelector<HTMLIFrameElement>(".continuum-frame");
const tellFrame = (message: Record<string, unknown>) =>
  frameElement()?.contentWindow?.postMessage(message, window.location.origin);

/** Isolate the delivered journal's typography and scroll director from the workbench. */
export function ContinuumFrame({
  embedded = false,
  onOpenPost,
  onOpen,
}: {
  embedded?: boolean;
  onOpenPost?: (slug: string) => void;
  onOpen?: (to: FigureDestination) => void;
}) {
  const [src] = useState(() => {
    const params = new URLSearchParams({
      mode: embedded ? "workspace" : "home",
    });
    return `/continuum/pulse.html?${params}${window.location.hash}`;
  });
  const [ready, setReady] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  // The story's place — chapter, report, cell — as its own URL states it.
  const [place, setPlace] = useState(() =>
    pulseHashState(window.location.hash),
  );
  const guided = embedded && Boolean(onOpenPost && onOpen);
  const [guideOpen, setGuideOpen] = useState(() => guided && initialGuide());
  const guideState = useRef(guideOpen);
  const focusGuide = useRef(false);
  useEffect(() => {
    if (embedded) window.scrollTo(0, 0);
    const restoreHash = () => {
      const frame = frameElement();
      if (
        frame?.contentWindow &&
        frame.contentWindow.location.hash !== location.hash
      ) {
        frame.contentWindow.location.hash = location.hash;
      }
    };
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameElement()?.contentWindow) return;
      if (event.data?.type === "unibench:pulse-ready") {
        // The story is complete and hidden under the intro. The intro starts
        // to leave now, and on the next frame the story lands underneath it
        // (the frame never lifts before it is complete, and lifts on its own
        // at most a second later if this message never reaches it).
        setReady(true);
        const story = frameElement()?.contentDocument;
        if (story) pressable(story);
        window.requestAnimationFrame(() =>
          tellFrame({ type: "unibench:intro-lift" }),
        );
        return;
      }
      if (event.data?.type === "unibench:pulse-dialog") {
        setDialogOpen(event.data.open === true);
        return;
      }
      // ⌘K pressed inside the studio is the dashboard's search everything.
      if (event.data?.type === "unibench:open-palette") {
        window.dispatchEvent(new CustomEvent("unibench:open-palette"));
        return;
      }
      // The studio bar's Guide button.
      if (event.data?.type === "unibench:guide-toggle") {
        if (!guided) return;
        const open = !guideState.current;
        guideState.current = open;
        focusGuide.current = open;
        rememberGuide(open);
        setGuideOpen(open);
        return;
      }
      if (event.data?.type !== "unibench:pulse-state") return;
      const hash = event.data.hash;
      if (
        typeof hash === "string" &&
        hash.startsWith("#v=4&") &&
        hash.length < 6000
      ) {
        window.history.replaceState(
          null,
          "",
          `${location.pathname}${location.search}${hash}`,
        );
        const next = pulseHashState(hash);
        setPlace((current) =>
          current?.chapter === next?.chapter &&
          current?.report === next?.report &&
          current?.cell === next?.cell
            ? current
            : next,
        );
      }
    };
    window.addEventListener("message", receive);
    // A journal that never reports ready must not stay hidden behind the intro.
    const fallback = window.setTimeout(() => setReady(true), 12000);
    window.addEventListener("hashchange", restoreHash);
    window.addEventListener("popstate", restoreHash);
    return () => {
      window.removeEventListener("message", receive);
      window.clearTimeout(fallback);
      window.removeEventListener("hashchange", restoreHash);
      window.removeEventListener("popstate", restoreHash);
    };
  }, [embedded, guided]);
  // The studio bar's Guide button shows whether the guide is open.
  useEffect(() => {
    if (guided && ready)
      tellFrame({ type: "unibench:guide-state", open: guideOpen });
  }, [guided, ready, guideOpen]);
  // Opened over the story, the guide takes focus; beside it, the story keeps it.
  useEffect(() => {
    if (!guideOpen || !focusGuide.current) return;
    focusGuide.current = false;
    const host = document.querySelector(".continuum-embedded");
    if (host && host.clientWidth < DOCKED)
      document
        .querySelector<HTMLElement>(".pulse-guide")
        ?.focus({ preventScroll: true });
  }, [guideOpen]);
  const closeGuide = () => {
    guideState.current = false;
    rememberGuide(false);
    setGuideOpen(false);
    // Focus returns to the Guide button that opens it again.
    frameElement()?.focus();
    tellFrame({ type: "unibench:guide-state", open: false, focus: true });
  };
  // While a story dialog is open in the studio, the dashboard's rail, top bar
  // and guide sit behind the same backdrop; a click there closes the dialog.
  useEffect(() => {
    if (!embedded || !dialogOpen) return;
    const shell = document.querySelector(".app-shell");
    const close = () => tellFrame({ type: "unibench:pulse-close" });
    const onClick = (event: MouseEvent) => {
      if (
        !(event.target as Element | null)?.closest?.(
          ".icon-rail, .topbar, .pg-dock",
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    shell?.classList.add("pulse-dialog-open");
    document.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey);
    return () => {
      shell?.classList.remove("pulse-dialog-open");
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [embedded, dialogOpen]);
  const showGuide = Boolean(guided && guideOpen && onOpenPost && onOpen);
  // The guide's presence on screen: "open", "closing" while it leaves, or
  // "closed". Closing is presentation only — the story takes its room back at
  // once and the leaving guide takes no input. Opened again mid-exit, the same
  // guide turns back from where it is. The subscription also keeps this
  // page's Motion switch live when another tab changes it, which the story
  // follows.
  const reduced = useReducedMotion();
  const [dock, setDock] = useState<"open" | "closing" | "closed">(
    showGuide ? "open" : "closed",
  );
  if (showGuide && dock !== "open") setDock("open");
  else if (!showGuide && dock === "open")
    setDock(reduced || document.hidden ? "closed" : "closing");
  const dockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (dock !== "closing") return;
    // Only this exit may remove the guide: reopened mid-way, its transitions
    // are replaced and its completion is ignored.
    let current = true;
    const leave = () => {
      if (current) setDock("closed");
    };
    const exit = dockRef.current?.getAnimations?.() ?? [];
    Promise.all(exit.map((run) => run.finished)).then(leave, () => undefined);
    const limit = window.setTimeout(leave, GUIDE_EXIT_LIMIT_MS);
    return () => {
      current = false;
      window.clearTimeout(limit);
    };
  }, [dock]);
  const leaving = dock === "closing";
  return (
    <div
      className={`continuum-host ${embedded ? "continuum-embedded" : "continuum-home"}${showGuide ? " has-guide" : ""}`}
    >
      <iframe
        className="continuum-frame"
        title="Frontier Pulse"
        src={src}
        allow="fullscreen"
      />
      {dock !== "closed" && onOpenPost && onOpen && (
        <>
          <div
            className="pg-scrim"
            data-state={dock}
            aria-hidden="true"
            onClick={leaving ? undefined : closeGuide}
          />
          <div
            ref={dockRef}
            className="pg-dock"
            data-state={dock}
            inert={leaving}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !dialogOpen) closeGuide();
            }}
          >
            <PulseGuide
              act={place?.chapter.act ?? 0}
              report={place?.report ?? null}
              cell={place?.cell ?? null}
              onClose={closeGuide}
              onGo={(act) => tellFrame({ type: "unibench:pulse-go", act })}
              onAction={(act, action: PulseAction) =>
                tellFrame({ type: "unibench:pulse-do", act, ...action })
              }
              onOpenPost={onOpenPost}
              onOpen={onOpen}
            />
          </div>
        </>
      )}
      <div
        className={`continuum-intro ${ready ? "is-done" : ""}`}
        aria-hidden="true"
      >
        <BrandMark className="continuum-intro-mark" />
        <span className="continuum-intro-word">UniBench</span>
        <span className="continuum-intro-edition">Frontier Pulse</span>
        <span className="continuum-intro-bar">
          <i />
        </span>
      </div>
    </div>
  );
}
