// Darash offline support.
// The app itself (pages, scripts, fonts) and every API answer it reads are kept on the device, so what you
// have opened before still works without a connection. Online, the network always comes first, so you see
// the latest version; the saved copy is only used when the network fails or is too slow.
const SHELL = "darash-shell-v1";
const DATA = "darash-data";
const FILES = ["/", "/index.html", "/app.js", "/style.css", "/refs.js", "/doc.js", "/editor.js", "/manifest.webmanifest",
  "/icon.svg", "/icon-180.png", "/icon-192.png", "/icon-512.png",
  "/fonts/inter-latin-wght-normal.woff2", "/fonts/literata-latin-wght-normal.woff2", "/fonts/literata-latin-wght-italic.woff2",
  "/fonts/literata-greek-wght-normal.woff2", "/fonts/literata-greek-ext-wght-normal.woff2"];
// Never kept: signing in and out, downloads, and anything that changes data.
const SKIP = /^\/api\/(login|logout|export)/;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("darash-shell-") && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The network, but give up after a while on a bad connection so the saved copy can be shown.
function net(req, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("slow")), ms);
    fetch(req).then((r) => { clearTimeout(t); resolve(r); }, (err) => { clearTimeout(t); reject(err); });
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    if (SKIP.test(url.pathname)) return;
    e.respondWith(apiGet(req));
    return;
  }
  e.respondWith(shellGet(req, url));
});

async function apiGet(req) {
  const cache = await caches.open(DATA);
  try {
    const res = await net(req, 6000);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) { const h = new Headers(hit.headers); h.set("X-Darash-Offline", "1"); return new Response(hit.body, { status: hit.status, headers: h }); }
    return new Response(JSON.stringify({ error: "You're offline, and this isn't saved on this device yet", offline: true }),
      { status: 503, headers: { "Content-Type": "application/json" } });
  }
}

async function shellGet(req, url) {
  const cache = await caches.open(SHELL);
  const key = req.mode === "navigate" ? "/index.html" : url.pathname;
  try {
    const res = await net(req, 5000);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(key)) || (await cache.match(req)) || Response.error();
  }
}

// From the app: keep a list of API answers (for offline), or forget everything (signing out).
self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (m.type === "clear") e.waitUntil(caches.delete(DATA));
  if (m.type === "keep") e.waitUntil(keep(m.urls || [], m.id, e.source));
});
async function keep(urls, id, client) {
  const cache = await caches.open(DATA);
  let done = 0, failed = 0;
  const queue = urls.slice();
  const worker = async () => {
    while (queue.length) {
      const u = queue.shift();
      try {
        if (!(await cache.match(u)) || !/^\/api\/read\//.test(u)) {
          const res = await fetch(u, { credentials: "same-origin" });
          if (res.ok) await cache.put(u, res); else failed++;
        }
      } catch (err) { failed++; }
      done++;
      if (client && (done % 20 === 0 || done === urls.length)) client.postMessage({ type: "kept", id, done, total: urls.length, failed });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
