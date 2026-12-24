import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { pulseHashState } from "../../lib/pulse";
import type { PulseAction } from "../../lib/pulseGuide";

// Styles: continuum.css. The dashboard (App.tsx) and the home page
// (site-home.css) each load it themselves, because this module is shared
// between their bundles and a stylesheet imported here would change where it
// lands in the dashboard's cascade.

/** Whether the chapter guide is open, remembered in this browser. */
const GUIDE_KEY = "unibench.pulse.guide.v1";
/**
 * Below this host width the guide covers the story instead of sitting beside
 * it (the `pulse-host` container query in continuum.css).
 */
const DOCKED = 1061;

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

/** What the frame hands Pulse studio's chapter guide: the reader's place and the story's controls. */
export interface PulseGuideSlot {
  act: number;
  report: string | null;
  cell: string | null;
  onClose: () => void;
  onGo: (act: number) => void;
  onAction: (act: number, action: PulseAction) => void;
}

/** Isolate the delivered journal's typography and scroll director from the workbench. */
export function ContinuumFrame({
  embedded = false,
  guide,
}: {
  embedded?: boolean;
  /** Pulse studio's chapter guide. The home page has none, so it never loads one. */
  guide?: (slot: PulseGuideSlot) => ReactNode;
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
  const guided = embedded && Boolean(guide);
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
        setReady(true);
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
  const showGuide = guided && guideOpen && guide;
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
      {showGuide && (
        <>
          <div className="pg-scrim" aria-hidden="true" onClick={closeGuide} />
          <div
            className="pg-dock"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !dialogOpen) closeGuide();
            }}
          >
            {showGuide({
              act: place?.chapter.act ?? 0,
              report: place?.report ?? null,
              cell: place?.cell ?? null,
              onClose: closeGuide,
              onGo: (act) => tellFrame({ type: "unibench:pulse-go", act }),
              onAction: (act, action) =>
                tellFrame({ type: "unibench:pulse-do", act, ...action }),
            })}
          </div>
        </>
      )}
      <div
        className={`continuum-intro ${ready ? "is-done" : ""}`}
        aria-hidden="true"
      >
        <span className="continuum-intro-mark brand-glyph">
          <i />
          <i />
          <i />
        </span>
        <span className="continuum-intro-word">UniBench</span>
        <span className="continuum-intro-edition">Frontier Pulse</span>
        <span className="continuum-intro-bar">
          <i />
        </span>
      </div>
    </div>
  );
}
