/**
 * The modules each place renders that load on first use (App.tsx, placeCode),
 * by view id, as paths from the project root.
 *
 * Fetched only by the entry, a link straight to one of these places would
 * render after the page's load event, too late for the browser to restore a
 * reload's scroll position. vite.config.ts writes them into index.html
 * instead (firstPlaceScript): the browser fetches the place's code beside the
 * entry, and the parser runs it after the entry and holds the load event
 * until it has run. main.tsx renders the place in the first commit as soon as
 * its code is in, which is as soon after load as when every view was in the
 * entry (React's first render always lands just after load).
 */
export const firstPlaceModules: Readonly<Record<string, readonly string[]>> = {
  model: ["src/components/modelcard/ModelCard.tsx"],
  models: ["src/components/models/ModelWorkspace.tsx"],
  journal: ["src/components/journal/Journal.tsx"],
  frontier: ["src/components/frontier/FrontierLab.tsx"],
  compare: ["src/components/ComparisonView.tsx"],
  reviews: ["src/components/reviews/ReviewWorkspace.tsx"],
  live: ["src/components/live/LiveSources.tsx"],
  observatory: [
    "src/components/observatory/KineticObservatory.tsx",
    "src/components/observatory/EvidenceStrata.tsx",
  ],
  monitor: ["src/components/monitor/AgentMonitor.tsx"],
};

/**
 * The inline classic script index.html carries at the end of its body. For a
 * link straight to one of these places (?view=…, as App reads it), it writes
 * the place's module scripts into the document while the parser is still
 * running, so they are parser-inserted: deferred, run in document order after
 * the entry, and the load event waits for them. `preload` lists, per place,
 * the chunks those modules import that the entry does not, so they are
 * fetched at once rather than after the module that asks for them.
 */
export function firstPlaceScript(
  scripts: Readonly<Record<string, readonly string[]>>,
  preload: Readonly<Record<string, readonly string[]>> = {},
): string {
  const tags: Record<string, string> = {};
  for (const [view, sources] of Object.entries(scripts))
    tags[view] = [
      ...(preload[view] ?? []).map(
        (href) => `<link rel="modulepreload" crossorigin href="${href}">`,
      ),
      ...sources.map(
        (src) => `<script type="module" crossorigin src="${src}"></script>`,
      ),
    ].join("");
  // Escaped so the inline script never contains "</" (it would end the
  // script element early).
  const json = JSON.stringify(tags).replace(/</g, "\\u003c");
  // document.write, not appendChild: only a parser-inserted module script
  // keeps document order, so the place's code runs after the entry (and, on
  // the dev server, after React's refresh preamble and the stylesheet order
  // App.tsx pins). The view id from the URL only picks one of these strings,
  // all fixed at build time; nothing from the URL is ever written.
  return (
    "(function(){" +
    'var v=new URLSearchParams(location.search).get("view"),t=' +
    json +
    ";if(v&&Object.prototype.hasOwnProperty.call(t,v))document.write(t[v])" +
    "})();"
  );
}
