import { useEffect, useState } from "react";
import "./continuum.css";

/** Isolate the delivered journal's typography and scroll director from the workbench. */
export function ContinuumFrame({ embedded = false }: { embedded?: boolean }) {
  const [src] = useState(() => {
    const params = new URLSearchParams({
      mode: embedded ? "workspace" : "home",
    });
    return `/continuum/pulse.html?${params}${window.location.hash}`;
  });
  const [ready, setReady] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  useEffect(() => {
    if (embedded) window.scrollTo(0, 0);
    const restoreHash = () => {
      const frame =
        document.querySelector<HTMLIFrameElement>(".continuum-frame");
      if (
        frame?.contentWindow &&
        frame.contentWindow.location.hash !== location.hash
      ) {
        frame.contentWindow.location.hash = location.hash;
      }
    };
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const frame =
        document.querySelector<HTMLIFrameElement>(".continuum-frame");
      if (event.source !== frame?.contentWindow) return;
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
  }, [embedded]);
  // While a story dialog is open in the studio, the dashboard's rail and top
  // bar sit behind the same backdrop; a click there closes the dialog.
  useEffect(() => {
    if (!embedded || !dialogOpen) return;
    const shell = document.querySelector(".app-shell");
    const close = () =>
      document
        .querySelector<HTMLIFrameElement>(".continuum-frame")
        ?.contentWindow?.postMessage(
          { type: "unibench:pulse-close" },
          window.location.origin,
        );
    const onClick = (event: MouseEvent) => {
      if (!(event.target as Element | null)?.closest?.(".icon-rail, .topbar"))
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
  return (
    <div
      className={`continuum-host ${embedded ? "continuum-embedded" : "continuum-home"}`}
    >
      <iframe
        className="continuum-frame"
        title="Frontier Pulse"
        src={src}
        allow="fullscreen"
      />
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
