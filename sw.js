// Keeps a copy of the app so it opens offline. Records are not stored here.
// Change VERSION whenever any app file changes, or phones keep the old one.
const VERSION = "v1";
const CACHE = `viva-water-${VERSION}`;
const FILES = [
  "./", "styles.css", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  ...["app", "backup", "dates", "dom", "message", "report", "store", "water", "xlsx"].map((f) => `js/${f}.js`),
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith("viva-water-") && key !== CACHE).map((key) => caches.delete(key)),
  )));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(event.request, { ignoreSearch: true }))
    .then((hit) => hit ?? fetch(event.request)));
});
