/*
 * Everything behind the front door: the dashboard and Frontier Pulse, with
 * all their sheets. main.tsx loads it when the address asks for one of them.
 */
import App from "./App";
import "./styles.css";
import "./charts.css";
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
import "./cosmic/topics.css";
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
// The honeycomb every bar and mark is cut from, and last of all the plate
// every control is drawn on.
import "./cosmic/comb.css";
import "./cosmic/kit.css";

export default App;
