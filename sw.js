// Service worker: l'app funziona anche senza rete (i dati sono già sul telefono).
// Le tessere della mappa visitate di recente restano in una piccola cache.
const VERSIONE = "v12";
const GUSCIO = `guscio-${VERSIONE}`;
const TESSERE = "tessere";
const FILE = ["./", "index.html", "style.css", "app.js", "noi.js", "manifest.webmanifest",
  "globo.js", "coppia.js", "figure/lui.png", "figure/lei.png", "figure/insieme.png", "vendor/d3-array.min.js", "vendor/d3-geo.min.js", "dati/mondo.json", "dati/mondo-medio.json", "dati/mondo-fine.json",
  "icone/icona-180.png", "icone/icona-192.png", "icone/icona-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(GUSCIO).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith("guscio-") && n !== GUSCIO).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname === "tile.openstreetmap.org") {
    e.respondWith(caches.open(TESSERE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === "opaque") {
        c.put(e.request, r.clone());
        c.keys().then((ks) => { if (ks.length > 600) ks.slice(0, ks.length - 600).forEach((k) => c.delete(k)); });
      }
      return r;
    }).catch(() => new Response("", { status: 504 })));
    return;
  }
  if (url.origin === location.origin) {
    // Prima la rete (così gli aggiornamenti arrivano subito), poi la cache se offline.
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) caches.open(GUSCIO).then((c) => c.put(e.request, r.clone()));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
