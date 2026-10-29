// Port-free static serving of a Vite build through Playwright routing.
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
export const ORIGIN = "http://unibench.test";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml" };
/** hooks: (url) => "abort" | "hold" | undefined, consulted before serving. */
export async function serve(context, dist, hooks = () => undefined) {
  const held = [];
  await context.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const hook = hooks(url);
    if (hook === "abort") return route.abort();
    if (hook === "hold") { await new Promise((r) => held.push(r)); }
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
    let file = join(dist, decodeURIComponent(url.pathname));
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (extname(url.pathname)) return route.fulfill({ status: 404, body: "" });
      file = join(dist, "index.html");
    }
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
  return { release: () => { while (held.length) held.shift()(); }, heldCount: () => held.length };
}
