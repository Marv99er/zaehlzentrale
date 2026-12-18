// Offline-Hülle. Bei jeder Änderung an der App VERSION erhöhen, sonst kommt sie nicht an.
// Zuerst aus dem Cache, damit die App auch im Keller mit schlechtem Empfang sofort startet.
const VERSION = "v11";
const CACHE = `zaehlzentrale-${VERSION}`;
const HUELLE = ["./", "index.html", "app.css", "app.js", "rechnen.js", "speicher.js", "diagramm.js", "tank.js", "schrift/gabarito.woff2", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(HUELLE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    // Nur eigene Caches: Mehrere Apps teilen sich dieselbe Adresse.
    .then((k) => Promise.all(k.filter((x) => x.startsWith("zaehlzentrale-") && x !== CACHE).map((x) => caches.delete(x))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
