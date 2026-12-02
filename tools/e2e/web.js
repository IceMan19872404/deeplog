// Local stand-in for the nginx container: serves <frontend dir> on <port>,
// proxies /api/ to the API (API_PORT, default 3000) and, with WITH_CSP=1,
// sends the same security headers as frontend/nginx.conf.
// Usage: WITH_CSP=1 API_PORT=3000 node web.js <frontend dir> <port>
const http = require("http");
const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || ".");
const port = Number(process.argv[3] || 8080);
const apiPort = Number(process.env.API_PORT || 3000);
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".webp": "image/webp" };

http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    const upstream = http.request({ host: "127.0.0.1", port: apiPort, path: req.url, method: req.method, headers: { ...req.headers, "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "http" } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    upstream.on("error", () => { res.writeHead(502); res.end("bad gateway"); });
    req.pipe(upstream);
    return;
  }
  const url = new URL(req.url, "http://x");
  let file = path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  const isAsset = /^\/(js|styles|fonts|assets)\//.test(url.pathname);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (isAsset) { res.writeHead(404); return res.end(); }
    file = path.join(root, "index.html");
  }
  const headers = { "Content-Type": types[path.extname(file)] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" };
  if (process.env.WITH_CSP && !isAsset) {
    headers["Content-Security-Policy"] = csp;
    headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=(), payment=()";
    headers["Referrer-Policy"] = "no-referrer";
  }
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`web ${root} on :${port} -> api :${apiPort}`));
