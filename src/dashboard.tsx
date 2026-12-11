import App from "./App";
// The dashboard's cascade: component styles arrive with App, then these
// layers in this order.
import "./styles.css";
import "./charts.css";
import "./readability.css";
import "./design-v2.css";
import "./polish.css";
import "./midnight.css";
// Motion only; loaded last so its states win (see the file header).
import "./motion.css";

/** The dashboard: `/dashboard` and every `?view=` workspace. */
export default App;
