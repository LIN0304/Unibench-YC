// The dashboard's cascade, in order. Workspace code loads on demand
// (lib/workspaces), but every dashboard stylesheet loads here, up front, so
// the cascade never depends on which workspace opened first. This is the
// only place these sheets are imported: one imported by on-demand code would
// take the bundler's order instead of this one, and the build checks it
// (vite.config.ts). continuum.css styles the Pulse frame, which the home
// page's bundle shares.
import "./components/capability-map.css";
import "./components/visual-panel-boundary.css";
import "./components/comparison.css";
import "./components/models/timeline.css";
import "./components/company-mark.css";
import "./components/models/models.css";
import "./components/models/profiles.css";
import "./components/overview/overview.css";
import "./components/journal/journal.css";
import "./components/observatory/observatory.css";
import "./components/observatory/strata.css";
import "./components/command-palette.css";
import "./components/monitor/monitor.css";
import "./components/frontier/frontier.css";
import "./components/home/continuum.css";
import "./components/live/live.css";
import "./components/reviews/reviews.css";
// Then the dashboard's own layers.
import "./styles.css";
import "./charts.css";
import "./readability.css";
import "./design-v2.css";
import "./polish.css";
import "./midnight.css";
// Motion only; loaded last so its states win (see the file header).
import "./motion.css";
import App from "./App";
import { isView } from "./lib/routes";
import { loadWorkspace } from "./lib/workspaces";

/**
 * The first view's own code; main.tsx renders once it is here. The page's
 * preload script has usually fetched it already, alongside this bundle.
 */
const requested = new URLSearchParams(window.location.search).get("view");
export const ready = loadWorkspace(isView(requested) ? requested : "dashboard");

/** The dashboard: `/dashboard` and every `?view=` workspace. */
export default App;
