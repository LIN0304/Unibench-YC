import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
// Mono carries 400 and 700 only (docs/COSMIC.md, type): a faux 500 or 600
// smears the instrument's strokes. 700 also warms at idle (App.tsx).
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/700.css";
import { isFront } from "./front/route";

const root = ReactDOM.createRoot(document.getElementById("root")!);
const render = (Page: React.ComponentType) =>
  root.render(
    <React.StrictMode>
      <Page />
    </React.StrictMode>,
  );

// The front door is small; the dashboard and the story are many times its
// size. Each address loads its own, and vite.config.ts names those files in
// the page's head, so neither waits for this one to ask.
if (isFront(window.location)) {
  void import("./front/Front").then((front) => render(front.default));
  // A link into the story, pasted over the front door's own address.
  window.addEventListener("hashchange", () => {
    if (!isFront(window.location)) window.location.reload();
  });
} else {
  delete document.documentElement.dataset.front;
  void import("./product").then((product) => render(product.default));
}
