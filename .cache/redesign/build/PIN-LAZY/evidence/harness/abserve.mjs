// Static A/B server for two production builds on one port (harness only):
// the Host header picks the build (head.localhost / unit.localhost). SPA
// fallback to index.html. /api/* is proxied to one backend for both builds
// (PIN-LAZY changes no backend code), as `vite preview` would proxy it.
//   node abserve.mjs <port> <backend-port> head=<dist> unit=<dist>
import { createServer, request } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";
const [port, backend, ...pairs] = process.argv.slice(2);
const roots = Object.fromEntries(pairs.map((p) => p.split("=")));
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".json": "application/json",
  ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml", ".wasm": "application/wasm",
  ".mjs": "text/javascript", ".webmanifest": "application/manifest+json" };
createServer((req, res) => {
  const host = (req.headers.host ?? "").split(":")[0].split(".")[0];
  const root = roots[host];
  if (!root) { res.writeHead(404); return res.end("unknown host"); }
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    const upstream = request({ host: "127.0.0.1", port: Number(backend), path: req.url, method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${backend}` } }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
    upstream.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    return req.pipe(upstream);
  }
  let file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(url.pathname)) { res.writeHead(404); return res.end(); }
    file = join(root, "index.html");
  }
  const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-length": statSync(file).size };
  if (url.pathname.startsWith("/assets/")) headers["cache-control"] = "public, max-age=31536000, immutable";
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
}).listen(Number(port), "127.0.0.1", () => console.log(`abserve on ${port} (api -> ${backend}): ${JSON.stringify(roots)}`));
