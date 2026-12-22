// Minimaler Service Worker: App-Shell cachen (nur HTTPS/localhost aktiv). API und WS nie cachen.
const CACHE = "pcc-shell-v68";
const SHELL = ["./", "index.html", "style.css", "ui.js", "light.js", "app.js", "pin.js", "chart.js", "room-mesh.js", "room.js", "stage.js", "dash.js", "ruler.js", "guard.js", "scenes.js", "schedules.js", "energy.js", "deeplink.js", "actions.js", "upload.js", "browse.js", "monitor.js", "remote.js", "devices.js", "agentfx.js", "gallery.js", "claude.js", "agentinfo.js", "hubinfo.js", "selftest.js", "practice.js", "fps.js", "display.js", "inbox.js", "steam.js", "command.js", "back.js", "room-tall.bin", "room-wide.bin", "fonts/sofia-sans.woff2", "fonts/sofia-sans-extra-condensed.woff2", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "icon-maskable-192.png", "icon-maskable-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("pcc-shell") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Android „Teilen“: Dateien in den Cache legen, die Seite lädt sie hoch (sie kennt das Token).
async function handleShare(request) {
  const scope = self.registration.scope;
  const files = (await request.formData()).getAll("files").filter(f => f && typeof f !== "string");
  const cache = await caches.open("pcc-share");
  let i = 0;
  for (const f of files) {
    await cache.put(
      new Request(scope + "shared/" + Date.now() + "-" + i++),
      new Response(f, { headers: { "X-Filename": encodeURIComponent(f.name), "Content-Type": f.type || "application/octet-stream" } }),
    );
  }
  return Response.redirect(scope + "?share=" + files.length, 303);
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === new URL("share", self.registration.scope).pathname) {
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== "GET" || url.pathname.includes("/api/") || url.pathname.endsWith("/ws")) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request)));
});
