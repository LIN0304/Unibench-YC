import React from "react";
import ReactDOM from "react-dom/client";
import { flushSync } from "react-dom";
import "@fontsource-variable/inter";
// Mono carries 400 and 700 only (docs/COSMIC.md, type): a faux 500 or 600
// smears the instrument's strokes. 700 also warms at idle (App.tsx).
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/700.css";
import App, { firstPlaceReady } from "./App";
import "./styles.css";
import "./charts.css";

const render = () =>
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
// A link straight to a lazy view waits for its code, which index.html
// already fetches beside the entry (src/firstPlace.ts), then renders at once
// (flushSync), so the view is in the first commit, as soon after the page's
// load event as when it was in the entry. A failed load renders anyway: the
// view then offers a retry.
const ready = firstPlaceReady();
const renderNow = () => flushSync(render);
if (ready) void ready.then(renderNow, renderNow);
else render();

import "./readability.css";

import "./design-v2.css";

import "./polish.css";
import "./midnight.css";
// The cosmic layers come after every legacy sheet, so their tokens and
// primitives win at equal specificity (docs/COSMIC.md).
import "./cosmic/tokens.css";
import "./cosmic/base.css";
import "./cosmic/primitives.css";
import "./cosmic/motion.css";
// Motion only; loaded after the legacy layers so its states win (see the
// file header).
import "./motion.css";
// Per-page restyles, one file per page unit, last of all.
import "./cosmic/pages/shell.css";
import "./cosmic/pages/palette.css";
import "./cosmic/pages/overview.css";
import "./cosmic/pages/models.css";
import "./cosmic/pages/modelcard.css";
import "./cosmic/pages/frontier.css";
import "./cosmic/pages/observatory.css";
import "./cosmic/pages/catalog.css";
import "./cosmic/pages/compare.css";
import "./cosmic/pages/reviews.css";
import "./cosmic/pages/reference.css";
import "./cosmic/pages/report-coverage.css";
import "./cosmic/pages/live.css";
import "./cosmic/pages/monitor.css";
import "./cosmic/pages/journal.css";
import "./cosmic/pages/lineage.css";
import "./cosmic/pages/launches.css";
