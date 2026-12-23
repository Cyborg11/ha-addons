// Minimaler Service Worker: App-Shell cachen (nur HTTPS/localhost aktiv). API und WS nie cachen.
// Den Namen des Caches und die Dateiliste (Kern und gewähltes Design) setzt der Hub beim Ausliefern in die nächste Zeile ein (webui.py):
// Beides ändert sich mit jeder Datei von selbst, niemand muss eine Nummer hochzählen.
const CACHE = "pcc-shell-dev", SHELL = ["./"];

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

// Nur der eigene Cache zählt. Nach einem Update läuft der alte Service Worker noch kurz weiter: Er darf seinen gelöschten Cache nicht neu anlegen.
const mine = key => caches.open(CACHE).then(c => c.match(key));
function keep(r, key) {
  if (r.ok && r.type === "basic") { const copy = r.clone(); caches.has(CACHE).then(yes => yes && caches.open(CACHE).then(c => c.put(key, copy))); }
  return r;
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname === new URL("share", self.registration.scope).pathname) {
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== "GET" || url.pathname.includes("/api/") || url.pathname.endsWith("/ws")) return;
  if (url.searchParams.has("v")) {                         // Adresse mit Version: Der Inhalt dahinter ändert sich nie
    e.respondWith(mine(e.request).then(hit => hit || fetch(e.request).then(r => keep(r, e.request))));
    return;
  }
  // Die Seite steht nur einmal im Cache, egal mit welcher Adresse sie kam (?design=, ?share=): ohne Verbindung ist es die zuletzt gezeigte
  const key = e.request.mode === "navigate" ? self.registration.scope : e.request;
  e.respondWith(fetch(e.request).then(r => keep(r, key)).catch(() => mine(key)));
});
