import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
// Mono carries 400 and 700 only (docs/COSMIC.md, type): a faux 500 or 600
// smears the instrument's strokes. 700 also warms at idle (App.tsx).
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/700.css";
import { pressable } from "./cosmic/press";
import { isFilm, isFront } from "./front/route";

pressable();

const root = ReactDOM.createRoot(document.getElementById("root")!);
const render = (Page: React.ComponentType) =>
  root.render(
    <React.StrictMode>
      <Page />
    </React.StrictMode>,
  );

// The front door and Frontier Pulse are small; the dashboard is many times
// their size. Each address loads its own, and vite.config.ts names those
// files in the page's head, so neither waits for this one to ask. (Two
// imports in one `?:` would share the list of files of the second.)
const page = [
  { is: isFront, load: () => import("./front/Front") },
  { is: isFilm, load: () => import("./pulse/Film") },
].find(({ is }) => is(window.location));
if (page) {
  void page.load().then((module) => render(module.default));
  // A link into Pulse studio, pasted over this page's own address.
  window.addEventListener("hashchange", () => {
    if (!page.is(window.location)) window.location.reload();
  });
} else {
  delete document.documentElement.dataset.front;
  void import("./product").then((module) => render(module.default));
}
