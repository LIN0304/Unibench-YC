import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

/*
 * Benchmark graph (view=lineage). U0 stub, replaced by U16: App already
 * registers the view, its rail entry, its header actions and this lazy
 * branch, so the page can be reached and named before the graph exists.
 * The empty state says what is missing and where the records are today;
 * it draws nothing it does not have.
 */
export default function BenchmarkGraphView({
  onNavigate,
}: {
  onNavigate: (view: "explore") => void;
}) {
  const [notice, setNotice] = useState("");
  // The header's "Export families (CSV)" dispatches this event; until the
  // family table exists there is nothing to export, and the page says so
  // rather than leaving the click silent.
  useEffect(() => {
    const onExport = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== "lineage") return;
      setNotice(
        "Nothing to export yet: the family table arrives with the graph.",
      );
    };
    window.addEventListener("unibench:export", onExport);
    // App enables the header's export action only once this listener is in
    // place (SPEC §3.1 Work 5), and disables it again when it goes.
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
  return (
    <section
      className="panel cs-empty cs-bracketed"
      data-run="empty"
      aria-labelledby="lineage-empty-title"
    >
      <span className="cs-frame" data-frame="Research :: Benchmark graph" />
      <h2 id="lineage-empty-title" className="cs-prompt">
        Arriving in this build
      </h2>
      <p>
        The graph of benchmark families and their versions is being built. Every
        catalog record is already listed in the Benchmark catalog.
      </p>
      <button className="cs-button" onClick={() => onNavigate("explore")}>
        Open the Benchmark catalog <ArrowRight size={14} />
      </button>
      <p className="cs-label" role="status">
        {notice}
      </p>
    </section>
  );
}
