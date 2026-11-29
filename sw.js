// Offline support: keep every file the app has used, so it works without internet next time.
const CACHE = "faten-v5";
const CORE = ["./", "index.html", "app.js", "config.js", "gdrive.js", "smartcrop.js", "viewer.js", "frames.json", "manifest.webmanifest", "icons/icon-192.png",
  "fonts/Amiri-Bold.ttf", "fonts/IBMPlexSansArabic-Bold.ttf", "fonts/Tajawal-Bold.ttf",
  "fonts/Lalezar-Regular.ttf", "fonts/Inter-Light.otf"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  // app code: network first (so updates arrive), frames/fonts: cache first
  const codeFile = /\/(|index\.html|app\.js|config\.js|gdrive\.js|smartcrop\.js|viewer\.js|frames\.json|sw\.js)$/.test(url.pathname);
  e.respondWith(
    (codeFile
      ? fetch(e.request).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r; })
          .catch(() => caches.match(e.request))
      : caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
          const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r; })))
  );
});
