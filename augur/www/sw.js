// Service Worker von Augur: hält die App im Cache, damit sie ohne Netz startet.
// Die drei Zeilen unten ersetzt der Build (build/service-worker-plugin.ts). CACHE ändert sich mit jeder Datei von selbst.
const VERSION = "0.6.0";
const CACHE = "augur-app-96dd7e6a2cdf";
const DATEIEN = ["apple-touch-icon.png","assets/grund-BgmjFbq_.css","assets/grund-DCjluEVF.js","assets/index-BMmr-XAU.js","assets/index-loG8R3qj.css","assets/instrument-serif-latin-400-normal-DnYpCC2O.woff2","assets/instrument-serif-latin-ext-400-normal-C2je3j2s.woff2","assets/manrope-latin-ext-wght-normal-C-cYlMBm.woff2","assets/manrope-latin-wght-normal-B6Sd7_ZV.woff2","assets/mitspieler-DiVdj9v6.css","assets/mitspieler-skBtTWYD.js","icon-192.png","icon-512.png","icon-maskable-192.png","icon-maskable-512.png","icon.svg","./","manifest.webmanifest","mitspieler.html"];

// Aufrufe der Abgleich-Schnittstelle (docs/sync-api.md) gehen immer ins Netz und nie in den Cache.
const API = ["events", "health", "export", "live"];

// Alles oder nichts: Fehlt beim Laden eine Datei, bleibt die bisherige Version aktiv.
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: "reload" })))));
});

// Eine neue Version wartet, bis die App sie übernimmt. So wechselt nichts mitten in einer Eingabe.
self.addEventListener("message", (e) => {
  if (e.data === "uebernehmen") self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("augur-app-") && name !== CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (e) => {
  const anfrage = e.request;
  if (anfrage.method !== "GET") return;
  const url = new URL(anfrage.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const erster = url.pathname.slice(scope.pathname.length).split("/")[0];
  if (API.includes(erster)) return;

  // Jeder Seitenaufruf bekommt die gespeicherte Startseite, alles andere seine Datei aus dem Cache.
  const schluessel = anfrage.mode === "navigate" ? scope.href : anfrage;
  e.respondWith(
    caches
      .open(CACHE)
      .then((c) => c.match(schluessel, { ignoreVary: true }))
      .then((treffer) => treffer || fetch(anfrage)),
  );
});
