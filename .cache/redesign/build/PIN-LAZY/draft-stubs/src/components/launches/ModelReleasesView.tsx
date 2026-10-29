import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

/*
 * Model releases (view=launches). U0 stub, replaced by U17: App already
 * registers the view, its rail entry, its header actions and this lazy
 * branch, so the page can be reached and named before the ledger exists.
 * The empty state says what is missing and where release dates live today;
 * it draws no date it does not have.
 */
export default function ModelReleasesView({
  onNavigate,
}: {
  onNavigate: (view: "frontier") => void;
}) {
  const [notice, setNotice] = useState("");
  // The header's "Export ledger (CSV)" dispatches this event; until the
  // ledger exists there is nothing to export, and the page says so.
  useEffect(() => {
    const onExport = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== "launches") return;
      setNotice(
        "Nothing to export yet: the release ledger arrives with this view.",
      );
    };
    window.addEventListener("unibench:export", onExport);
    // App enables the header's export action only once this listener is in
    // place (SPEC §3.1 Work 5), and disables it again when it goes.
    window.dispatchEvent(
      new CustomEvent("unibench:export-ready", { detail: "launches" }),
    );
    return () => {
      window.removeEventListener("unibench:export", onExport);
      window.dispatchEvent(
        new CustomEvent("unibench:export-gone", { detail: "launches" }),
      );
    };
  }, []);
  return (
    <section
      className="panel cs-empty cs-bracketed"
      data-run="empty"
      aria-labelledby="launches-empty-title"
    >
      <span className="cs-frame" data-frame="Discover :: Model releases" />
      <h2 id="launches-empty-title" className="cs-prompt">
        Arriving in this build
      </h2>
      <p>
        The sourced release timeline is being built. The verified release
        registry is in Frontier lab today.
      </p>
      <button className="cs-button" onClick={() => onNavigate("frontier")}>
        Open Frontier lab <ArrowRight size={14} />
      </button>
      <p className="cs-label" role="status">
        {notice}
      </p>
    </section>
  );
}
