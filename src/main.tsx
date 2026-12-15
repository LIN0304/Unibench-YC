import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { isDashboardLocation } from "./lib/routes";

const root = document.getElementById("root")!;

// A new deploy replaces the hashed bundles, so a page opened before it can
// ask for a page bundle that no longer exists. It reloads once to pick up the
// new build; a second failure soon after is reported instead.
const RELOADED_AT = "unibench-reloaded-at";
function reloadOnce() {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT) || 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

// `/` only frames Frontier Pulse, so it never downloads the dashboard. The
// dashboard renders once its first view's own code is here as well.
const page = isDashboardLocation(window.location)
  ? import("./dashboard").then(async (dashboard) => {
      await dashboard.ready;
      return dashboard;
    })
  : import("./site-home");
page
  .then(({ default: Page }) => {
    ReactDOM.createRoot(root).render(
      <React.StrictMode>
        <Page />
      </React.StrictMode>,
    );
  })
  .catch(() => {
    if (reloadOnce()) return;
    root.textContent =
      "UniBench could not load. Check your connection, then reload the page.";
  });
