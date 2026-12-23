"use strict";
// Kern der App: Anmeldung, Verbindung zum Hub, Bereiche, mehrere PCs, Job-Karte und Kacheln. Wie das aussieht und wo es steht, bestimmt das
// Design (app/designs, Aufbau in DESIGNS.md). Dieser Code kennt nur die Elemente der Bausteine (app/blocks).
let token = store.get("pcc_ui_token") || "";
let ws, retry = 1000, wakeLock = null, view = "";

/* ---------------- Bereiche ---------------- */
// Welche Bereiche es gibt, steht im Layout: .view[data-view] ist ein Bereich, #tabs [data-tab] sein Knopf in der Navigation, der erste ist die
// Startseite. Links und Befehle nennen immer dieselben Namen (dash, steam, gallery, tools, files, auto, claude, system). Hat ein Design für
// einen davon keinen eigenen Bereich, sagt data-area, wo er untergebracht ist, zum Beispiel auf einer Unterseite ([data-sub], Knopf: [data-go]).
const views = [...document.querySelectorAll(".view")], HOME = views[0].dataset.view;
const viewEl = name => views.find(v => v.dataset.view === name), tabBtn = name => document.querySelector('#tabs [data-tab="' + name + '"]');
let tab = store.get("pcc_tab") || HOME;

function show(name) {
  view = name;                                                             // „wait“ ist der erste Moment nach dem Öffnen: noch keine Antwort vom Hub
  for (const id of ["login", "overview", "offline", "waking", "live"]) $(id).hidden = id !== name;
  $("tabs").hidden = name !== "live";
  $("pcbar").hidden = pcList.length < 2 || name === "login";
  paintSearch();
  place();
}
function place() {
  document.body.dataset.view = view; document.body.dataset.tab = view === "live" ? tab : "";
  if (PccDesign.place) PccDesign.place(view, tab);
  layout();
}

const tabAllowed = name => { const v = viewEl(name), b = tabBtn(name); return !!v && !(role === "view" && v.classList.contains("full")) && !(b && b.hidden); };
function showTab(name) {
  const at = viewEl(name) || document.querySelector('.view [data-area~="' + name + '"], .view[data-area~="' + name + '"]'), v = at && at.closest(".view");
  const to = v && tabAllowed(v.dataset.view) ? v.dataset.view : HOME, change = to !== tab;
  tab = to; store.set("pcc_tab", tab);
  for (const x of views) x.hidden = x.dataset.view !== tab;
  document.querySelectorAll("#tabs [data-tab]").forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  const sub = at && v.dataset.view === tab && at.closest("[data-sub]");
  showSub(sub ? sub.dataset.sub : "");
  if ($("more_open")) $("more_open").classList.toggle("on", !!tabBtn(tab) && tabBtn(tab).classList.contains("second"));
  if (change) window.scrollTo(0, 0);
  place();
}
document.querySelectorAll("#tabs [data-tab]").forEach(b => {
  b.onclick = () => {
    if (b.dataset.tab === tab) { closePart(); window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); return; }
    swap(() => showTab(b.dataset.tab));
  };
});

// Unterseite des offenen Bereichs zeigen. Ohne Angabe bleibt die letzte offen; fehlt dem Agenten eine Funktion, fällt ihr Knopf weg.
function showSub(name) {
  const v = viewEl(tab), pages = [...v.querySelectorAll("[data-sub]")], key = "pcc_sub|" + tab, btn = n => v.querySelector('[data-go="' + n + '"]');
  if (!pages.length) return;
  const now = [name, store.get(key), pages[0].dataset.sub].find(n => n && pages.some(p => p.dataset.sub === n) && !(btn(n) && btn(n).hidden));
  store.set(key, now);
  for (const p of pages) p.hidden = p.dataset.sub !== now;
  v.querySelectorAll("[data-go]").forEach(b => { const on = b.dataset.go === now; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
}
document.querySelectorAll(".view [data-go]").forEach(b => { b.onclick = () => { showSub(b.dataset.go); window.scrollTo(0, 0); place(); }; });

// Eine Stelle der Seite zeigen: öffnet Bereich, Unterseite, Bauteil und Aufklappbares, in dem sie steckt, und rollt hin
function reveal(el) {
  const v = el && el.closest(".view");
  if (!v) return false;                                                    // dieses Design zeigt den Baustein nicht
  const sub = el.closest("[data-sub]"), part = el.closest("[data-part]");
  showTab(v.dataset.view);
  if (sub) { showSub(sub.dataset.sub); place(); }
  if (part && PccDesign.openPart) PccDesign.openPart(part.dataset.part);
  for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
  setTimeout(() => {
    if (!seen(el)) return;
    el.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: el.offsetHeight > innerHeight * .7 ? "start" : "center" });
    el.classList.add("found"); setTimeout(() => el.classList.remove("found"), 1400);
  }, PccDesign.openPart ? 350 : 60);
  return true;
}

// Bauteile und Geräte des PCs: gpu, cpu, ram, disk, net, energy, health, screen, audio, input, power. data-part sagt, wo sie im Design stehen;
// ein Design mit eigenen Skripten kann sie anders öffnen (im Diorama fährt die Kamera hin). Antwortet es mit false, gilt der normale Weg.
const partEl = id => { const all = [...document.querySelectorAll('.view [data-part~="' + id + '"]')].filter(e => role === "full" || !e.closest(".full")); return all.find(e => !e.hidden) || all[0]; };
function openPart(id) {
  if (PccDesign.openPart && PccDesign.openPart(id) !== false) return;
  const el = partEl(id);
  if (el && el.hidden) { showTab(el.closest(".view").dataset.view); window.scrollTo(0, 0); } else reveal(el);
}
function closePart() { if (PccDesign.closePart) PccDesign.closePart(); }

// „Mehr“ am Handy: die Bereiche (.second), die nicht in die untere Leiste passen
if ($("more_open")) $("more_open").onclick = () => {
  const box = $("more_list");
  box.textContent = "";
  for (const b of document.querySelectorAll("#tabs .second")) {
    if (b.hidden) continue;
    const r = mk("button", null, "morerow" + (b.dataset.tab === tab ? " on" : "")); r.type = "button";
    r.append(b.querySelector("svg").cloneNode(true), mk("b", b.textContent.trim()), mk("span", b.dataset.hint || ""));
    r.onclick = () => { $("more_sheet").hidden = true; b.click(); };
    box.append(r);
  }
  $("more_sheet").hidden = false;
};
$("more_sheet").onclick = e => { if (e.target === $("more_sheet")) $("more_sheet").hidden = true; };

/* ---------------- Formatierung ---------------- */
const NB = "\u00a0";                                                      // geschütztes Leerzeichen: Zahl und Einheit bleiben zusammen
const n = (v, unit = "") => (v === null || v === undefined ? "–" : v + unit.replace(" ", NB));
const de = (v, digits) => v.toLocaleString("de-DE", { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 });
const gb = mb => (mb === null || mb === undefined ? "–" : de(mb / 1024, 1));
function rate(kbps) {
  kbps = kbps || 0;
  return kbps >= 1000 ? de(kbps / 1000, kbps >= 1e5 ? 0 : 1) + " Mbit/s" : Math.round(kbps) + " kbit/s";
}
const fmtSize = g => (g >= 1000 ? de(g / 1024, 2) + " TB" : Math.round(g) + " GB");
function level(v, warn, crit) { return v >= crit ? "crit" : v >= warn ? "warn" : "ok"; }
function span(sec) {                                                       // Dauer: „9 Std. 24 Min.“, ab zwei Tagen „20 Tagen“
  const m = Math.max(0, Math.floor(sec / 60)), h = Math.floor(m / 60);
  return h >= 48 ? Math.floor(h / 24) + " Tagen" : h ? h + " Std." + (h < 12 && m % 60 ? " " + (m % 60) + " Min." : "") : m + " Min.";
}
const kwh = v => (v == null ? "–" : v < 0.1 ? Math.round(v * 1000) + " Wh" : de(v, v >= 10 ? 1 : 2) + " kWh");

/* ---------------- Snapshot (etwa jede Sekunde) ---------------- */
function render(s) {
  if ($("badge").dataset.online === "uptime") $("badge").textContent = "läuft seit " + span(s.uptime_s || 0);
  renderJob(s);
  window.dispatchEvent(new CustomEvent("pcc:snap", { detail: s }));
}

/* ---------------- Job-Status (KI-Tools) ---------------- */
const JOB_STATE = { queued: "wartet", running: "läuft", done: "fertig", error: "Fehler" };
let previewKey = "", previewUrl = null, previewBusy = false;

function fmtEta(sec) {
  if (sec == null) return "";
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return "noch " + (m ? m + ":" + String(s).padStart(2, "0") + " Min." : s + " s");
}

async function loadPreview(job) {
  const key = job.job_id + ":" + job.preview_ver;
  if (previewBusy || key === previewKey) return;
  previewBusy = true;
  try {
    const r = await fetch(pcq("api/job/" + encodeURIComponent(job.job_id) + "/preview"), { headers: authHeaders() });
    if (r.ok) {
      const url = URL.createObjectURL(await r.blob());
      $("jpic").src = url;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = url; previewKey = key;
      window.dispatchEvent(new CustomEvent("pcc:preview"));
    }
  } catch (e) { /* nächster Versuch beim nächsten Update */ }
  previewBusy = false;
}
$("jimg").onclick = async () => {
  if (!previewUrl || !window.openViewer) return;
  try { openViewer({ blob: await (await fetch(previewUrl)).blob(), title: $("jtitle").textContent || "Vorschau", filename: "vorschau.png" }); } catch (e) { /* Vorschau gerade ersetzt */ }
};

// GPU-Sperre der KI-Tools (Phase 11.13): wer die GPU gerade hält; mit „Spiel hat Vorrang“ hält sie der Agent für das Spiel
function renderGpuLock(s) {
  const el = $("gpulock"), h = s.gpu_lock && s.gpu_lock.holder;
  el.hidden = !h;
  if (!h) return;
  const since = h.since ? " seit " + new Date(h.since * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
  el.textContent = h.by_agent ? h.owner + " hat Vorrang" + since + ". Neue KI-Jobs warten." : "Die Grafikkarte ist belegt von " + h.owner + since + ".";
}

function renderJob(s) {
  renderGpuLock(s);
  const j = s.job, card = $("job");
  card.hidden = !j;
  if (!j) { previewKey = ""; return; }
  card.className = "block job st-" + j.state;
  $("jtool").textContent = j.tool;
  $("jstate").textContent = JOB_STATE[j.state] || j.state;
  $("jtitle").textContent = (j.state === "error" && j.message) ? j.message : (j.title || "");
  $("jpct").textContent = Math.round(j.progress * 100) + " %";
  $("jbar").style.width = Math.round(j.progress * 100) + "%";
  $("jeta").textContent = j.cancel_requested && (j.state === "running" || j.state === "queued") ? "Abbruch angefordert …" : (j.state === "running" ? fmtEta(j.eta_s) : "");
  $("jcancel").hidden = !(features.includes("job_cancel") && role === "full" && (j.state === "running" || j.state === "queued") && !j.cancel_requested);
  // weitere Jobs nach Zustand: "1 läuft, 1 wartet"; Wartende stehen mit Titel in einer Liste unter dem aktuellen Job
  const all = s.jobs || [], run = all.filter(x => x.state === "running");
  const wait = all.filter(x => x.state === "queued" && x.job_id !== j.job_id).sort((a, b) => (a.position || 99) - (b.position || 99));
  const fin = all.filter(x => x.state === "done" || x.state === "error").length;
  const parts = [];
  if (all.length > 1) {
    if (run.length > 1) parts.push(run.length + " laufen");
    const w = wait.length + (j.state === "queued" ? 1 : 0);
    if (w) parts.push(w + (w === 1 ? " wartet" : " warten"));
    if (fin && !parts.length) parts.push(fin + " fertig");
  }
  $("jmore").textContent = parts.join(", ");
  const q = $("jqueue");
  q.textContent = "";
  for (const w of wait.slice(0, 4)) {
    const row = mk("div");
    row.append(mk("b", (w.position ? w.position + ". " : "") + (w.title || w.tool)), mk("span", w.title ? w.tool : "wartet"));
    q.append(row);
  }
  if (wait.length > 4) q.append(mk("div", "und " + (wait.length - 4) + " weitere"));
  q.hidden = !wait.length;
  $("jimg").hidden = !j.has_preview;
  if (j.has_preview) loadPreview(j);
}

/* ---------------- Tools (Kachel-Hub) ---------------- */
// Feste Symbole (Option icon); ohne Symbol zeigt die Kachel den Anfangsbuchstaben
const TILE_ICONS = {
  ai: '<path d="M4 20l9.500-9.500M15 9l2-2M17.500 3v3M16 4.500h3M20.500 8.500v2.500M19.200 9.800h2.600M10.500 3.500v2M9.500 4.500h2"/><path d="M12.300 9.300l2.400 2.400"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="1.500"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="1.500"/><path d="M16 10l5-3v10l-5-3z"/>',
  bot: '<path d="M4 5h16v11h-8l-4.500 4v-4H4zM8.500 9.500h7M8.500 12.500h4"/>',
  home: '<path d="M4 11l8-7 8 7v9.500h-5.500V14h-5v6.500H4z"/>',
  game: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.500 12.500h3M15.500 12h.01M18 14h.01"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  drink: '<path d="M6 3h12l-1.500 17.500h-9zM6.500 8h11"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="1.500"/><rect x="3" y="13" width="18" height="7" rx="1.500"/><path d="M7 7.500h.01M7 16.500h.01"/>',
  files: '<path d="M3 6.500h6l2 2.500h10v10.500H3z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
};
const TILE_STATE = { up: "erreichbar", error: "antwortet mit Fehler", down: "nicht erreichbar", pc_off: "PC ist aus", waking: "PC startet …" };
let toolsKey = "";

function tileIcon(t) {
  const s = mk("span", null, "ticon");
  if (TILE_ICONS[t.icon]) s.innerHTML = '<svg class="i" viewBox="0 0 24 24">' + TILE_ICONS[t.icon] + "</svg>";       // nur feste Symbole, nie Text aus der Option
  else s.append(mk("b", ([...t.name.trim()][0] || "?").toUpperCase()));
  return s;
}

function tileEl(t, u) {
  const off = t.state === "pc_off" || t.state === "waking";      // Seite läuft auf dem PC, der ist gerade nicht da: kein Link
  const el = mk(off ? "div" : "a", null, "tile" + (off ? " off" : "") + (t.state ? " t-" + t.state : ""));
  if (!off) { el.href = u.href; el.target = "_blank"; el.rel = "noopener"; }
  const d = mk("span", null, "tbody"), sm = mk("small", TILE_STATE[t.state] && t.state !== "up" ? TILE_STATE[t.state] : u.host);
  sm.title = u.host;
  d.append(mk("b", t.name), sm);
  el.append(tileIcon(t), d);
  if (!off) el.append(icon("out"));
  return el;
}

function fillTiles(box, list) {
  box.innerHTML = "";
  const groups = new Map();                       // Reihenfolge wie in der Option; Kacheln ohne Gruppe zum Schluss
  for (const t of list) {
    let u;
    try { u = new URL(t.url); } catch (e) { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    const g = t.group || "";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(tileEl(t, u));
  }
  const named = [...groups.keys()].some(g => g);
  for (const g of [...groups.keys()].filter(g => g).concat(groups.has("") ? [""] : [])) {
    const sec = mk("div", null, "tgroup"), grid = mk("div", null, "tiles");
    if (named) sec.append(mk("h2", g || "Weitere"));
    grid.append(...groups.get(g));
    sec.append(grid);
    box.append(sec);
  }
}

// Bereich „Tools“: alle Kacheln. Offline-Seite: nur die, die nicht auf dem PC laufen (Home Assistant, NAS …);
// für die PC-Kacheln steht dort schon „PC aufwecken“.
function renderTools(list) {
  const key = JSON.stringify(list);
  if (key === toolsKey) return;
  toolsKey = key;
  $("notools").hidden = list.length > 0;
  fillTiles($("tiles"), list);
  const away = list.filter(t => !t.on_pc);
  $("offtools").hidden = away.length === 0;
  fillTiles($("offtiles"), away);
}

/* ---------------- Mehrere PCs ---------------- */
const ALL = "__all";
let pcList = [], states = {}, current = store.get("pcc_pc") || "", role = "full", features = [];

// hängt ?pc=<id> an Hub-Aufrufe (ohne Angabe nimmt der Hub den ersten PC)
function pcq(url, id) {
  const pc = id || current;
  if (!pc || pc === ALL) return url;
  return url + (url.includes("?") ? "&" : "?") + "pc=" + encodeURIComponent(pc);
}
const pcName = id => {
  const p = pcList.find(x => x.id === id), s = states[id];
  return (p && p.name) || (s && (s.name || s.host)) || "PC";
};
const STATUS_TEXT = { online: "online", offline: "ausgeschaltet", waking: "startet" };
// Offline-Diagnose (Hub 0.41): PC antwortet über Tailscale, nur der Agent nicht. Gelb wie „startet“, Aufwecken hilft hier nicht.
const agentDown = m => !!m && m.status === "offline" && m.offline_reason === "agent_down";
const stateText = m => agentDown(m) ? "Agent antwortet nicht" : (STATUS_TEXT[m.status] || m.status);
const stateClass = m => agentDown(m) ? "waking" : m.status;

// Nur-Ansicht-Geräte: Steuerung, Dateien und Aufwecken verschwinden (der Hub lehnt sie ohnehin ab)
function applyRole(r) {
  role = r || "full";
  document.body.classList.toggle("readonly", role === "view");             // blendet alles mit .full aus
  paintSearch();
  if (role === "view" && viewEl(tab) && !tabAllowed(tab)) showTab(HOME);
}
const paintSearch = () => document.querySelectorAll('[data-do="search"]').forEach(b => { b.hidden = role !== "full" || ["", "login", "wait"].includes(view); });

// Bereiche zeigen, die der Agent meldet (data-feature, mehrere mit Leerzeichen: eine davon genügt); ältere Agenten bleiben unverändert.
// pcc:features kommt mit jeder Statusmeldung (etwa jede Sekunde), pcc:featureschange nur, wenn sich PC oder Funktionsliste ändern:
// Wer beim Agenten nachfragt, hört auf pcc:featureschange, sonst ginge jede Sekunde eine Anfrage raus.
let featuresKey = null;
function setFeatures(list) {
  features = Array.isArray(list) ? list : [];
  const key = current + "|" + features.join(","), changed = key !== featuresKey;
  featuresKey = key;
  if (changed) {
    document.querySelectorAll("[data-feature]").forEach(el => { el.hidden = !el.dataset.feature.split(" ").some(f => features.includes(f)); });
    if (view === "live") { if (tabAllowed(tab)) showSub(""); else showTab(HOME); }
  }
  window.dispatchEvent(new CustomEvent("pcc:features"));
  if (changed) { window.dispatchEvent(new CustomEvent("pcc:featureschange")); layout(); }
}

function setPcs(m) {
  pcList = m.pcs || [];
  applyRole(m.role);
  if (pcList.length < 2 && current === ALL) current = "";
  if (current !== ALL && !pcList.some(p => p.id === current)) current = m.default || (pcList[0] && pcList[0].id) || "";
  renderBar();
}

function renderBar() {
  const bar = $("pcbar");
  bar.hidden = pcList.length < 2 || view === "login";
  document.body.classList.toggle("many", !bar.hidden);
  if (bar.hidden) return;
  bar.textContent = "";
  for (const p of [{ id: ALL, name: "Alle" }, ...pcList]) {
    const b = mk("button", null, "chip" + (p.id === current ? " on" : "")); b.type = "button";
    if (p.id !== ALL) b.append(mk("i", null, "dot st-" + ((states[p.id] || {}).status || "offline")));
    b.append(p.name || pcName(p.id));
    b.onclick = () => selectPc(p.id);
    bar.append(b);
  }
}

function selectPc(id) {
  if (id === current) return;
  current = id; store.set("pcc_pc", id);
  previewKey = ""; toolsKey = ""; featuresKey = null;
  renderBar();
  window.dispatchEvent(new CustomEvent("pcc:pc", { detail: id }));
  if (id === ALL) { showOverview(); return; }
  if (states[id]) applyState(states[id]);
}

/* Übersicht: eine Front je PC, wird an Ort und Stelle aktualisiert (damit Klicks nicht verloren gehen) */
const ovCards = {};
function showOverview() {
  show("overview");
  $("host").textContent = "Alle PCs"; $("badge").textContent = pcList.filter(p => (states[p.id] || {}).status === "online").length + " von " + pcList.length + " laufen"; $("badge").className = "state";
  $("warn").hidden = true;
  renderOverview();
}

function ovCard(p) {
  const root = mk("div", null, "ov"), head = mk("div", null, "ovhead"), btns = mk("div", null, "row");
  const c = { root, dot: mk("i", null, "dot"), name: mk("b"), state: mk("span"), stats: mk("div", null, "ovstats"), job: mk("p", null, "ovjob"), open: mk("button", "Öffnen", "primary"), wake: mk("button", "Aufwecken", "ovwake"), msg: mk("p", null, "msg") };
  head.append(c.dot, c.name, c.state); btns.append(c.open, c.wake); root.append(head, c.stats, c.job, btns, c.msg);
  c.open.type = c.wake.type = "button";
  c.open.onclick = () => selectPc(p.id);
  c.wake.onclick = async () => {
    c.msg.textContent = "Sende Magic Packet …";
    try {
      const r = await fetch(pcq("api/wake", p.id), { method: "POST", headers: authHeaders() });
      c.msg.textContent = r.ok ? "" : "Fehler: " + ((await r.json().catch(() => ({}))).detail || r.status);
    } catch (e) { c.msg.textContent = "Hub nicht erreichbar"; }
  };
  return c;
}

function renderOverview() {
  const grid = $("ovgrid");
  for (const p of pcList) {
    if (!ovCards[p.id]) { ovCards[p.id] = ovCard(p); grid.append(ovCards[p.id].root); }
    const c = ovCards[p.id], m = states[p.id];
    c.name.textContent = p.name || pcName(p.id);
    const st = m ? m.status : "offline";
    c.dot.className = "dot st-" + (m ? stateClass(m) : st);
    c.state.textContent = m ? stateText(m) + (st === "waking" && m.waking_left != null ? ", noch " + m.waking_left + " s" : "") : "…";
    c.wake.hidden = !(m && st === "offline" && m.wol_configured && !agentDown(m));
    const s = m && m.snapshot;
    c.stats.textContent = "";
    if (st === "online" && s) {
      const g = s.gpu || {}, cpu = s.cpu || {}, r = s.ram || {};
      const rf = r.total_mb ? Math.round(100 * r.used_mb / r.total_mb) : null;
      for (const [label, val, unit, lv] of [["GPU", g.util_pct, "%", "ok"], ["Temperatur", g.temp_c, "°C", level(g.temp_c || 0, 75, 85)], ["CPU", cpu.util_pct != null ? Math.round(cpu.util_pct) : null, "%", "ok"], ["RAM", rf, "%", level(rf || 0, 85, 95)]]) {
        const d = mk("div", null, "fig lv-" + lv);
        d.append(mk("span", label), mk("b", n(val)), mk("i", val == null ? "" : unit));
        c.stats.append(d);
      }
    }
    const j = s && s.job;
    c.job.hidden = !(st === "online" && j);
    if (!c.job.hidden) c.job.textContent = j.tool + ": " + (j.title || JOB_STATE[j.state] || j.state) + ", " + Math.round(j.progress * 100) + " %";
  }
}

/* ---------------- Verbindung ---------------- */
function onMessage(m) {
  document.body.classList.remove("lost");
  if (m.pcs) { setPcs(m); return; }
  states[m.pc] = m;
  renderBar();
  if (current === ALL) { if ($("overview").hidden) showOverview(); else renderOverview(); return; }
  if (m.pc === current) applyState(m);
}

function applyState(m) {
  window.dispatchEvent(new CustomEvent("pcc:status", { detail: m.status }));
  $("host").textContent = m.name || (m.snapshot && m.snapshot.host) || m.host || "PC";
  const badge = $("badge");
  badge.textContent = stateText(m);
  badge.className = "state " + stateClass(m);
  $("warn").hidden = m.api_ok;
  setFeatures(m.features);
  renderTools(m.tools || []);
  if (m.status === "online") {
    if (view !== "live") { show("live"); showTab(tab); }
  } else if (m.status === "waking") {
    if (view !== "waking") show("waking");
    const left = m.waking_left ?? 0, total = m.waking_total || 120;
    $("countdown").textContent = left > 0 ? "Dauert höchstens noch " + left + " s." : "Dauert länger als erwartet.";
    $("wakebar").style.width = Math.max(4, Math.min(100, 100 * (1 - left / total))) + "%";
    $("wakehint").textContent = m.wake_mode === "cold"
      ? "Kaltstart: Windows fährt hoch, meldet sich per Autologin an und startet dann den Agenten. Das dauert meist 1 bis 3 Minuten."
      : "Magic Packet gesendet. Aus dem Energiesparmodus ist der PC meist nach wenigen Sekunden wieder da, nach Ruhezustand oder Herunterfahren dauert es länger.";
  } else {
    if (view !== "offline") show("offline");
    const down = agentDown(m);
    $("offtitle").textContent = down ? "Agent antwortet nicht" : "PC ist aus";
    $("wake").hidden = down;
    $("wake").disabled = !m.wol_configured;
    if (down) $("wakemsg").textContent = "Der PC ist an und über Tailscale erreichbar, nur der Agent läuft nicht.";
    else if (!m.wol_configured) $("wakemsg").textContent = "Aufwecken braucht die MAC-Adresse des PCs in den Add-on-Optionen (pc_mac).";
    $("offhint").textContent = down
      ? "Nach einem Neustart startet der Agent erst mit der Anmeldung: am PC anmelden. Sonst in der Aufgabenplanung „PC-Companion Agent“ prüfen oder agent\\restart_agent.ps1 ausführen."
      : "Läuft der PC, aber der Agent nicht (Absturz, Neustart ohne Anmeldung), hilft Aufwecken nicht. Dann am PC anmelden oder den Agenten starten.";
    paintOffline(m);
  }
  window.dispatchEvent(new CustomEvent("pcc:state", { detail: m }));
  if (m.status === "online" && m.snapshot) render(m.snapshot);
}

/* ---------------- Offline-Seite: zuletzt gesehen, letzte Werte ---------------- */
let offlineSince = null;
function ago(sec) {
  if (sec < 90) return "gerade eben";
  const m = Math.round(sec / 60);
  if (m < 90) return "vor " + m + " Min.";
  const h = Math.floor(sec / 3600), rest = Math.round((sec % 3600) / 60);
  if (h < 48) return "vor " + h + " Std." + (h < 10 && rest ? " " + rest + " Min." : "");
  return "vor " + Math.floor(sec / 86400) + " Tagen";
}
function paintOffline(m) {
  offlineSince = m.last_seen || null;
  tickOffline();
  const st = m.last_stats, box = $("offstats");
  box.hidden = !st;
  if (st) {
    const bits = [["Prozessor", st.cpu, "%"], ["Grafikkarte", st.gpu, "%"], ["", st.temp, "°C"], ["Arbeitsspeicher", st.ram, "%"]].filter(b => b[1] != null);
    box.textContent = "Letzte Werte: " + bits.map(b => (b[0] ? b[0] + NB : "") + b[1] + NB + b[2]).join(", ");
  }
  if ($("offhist").hidden === !!offlineSince) { $("offhist").hidden = !offlineSince; layout(); }
}
function tickOffline() {
  if ($("offline").hidden) return;
  $("offseen").textContent = offlineSince ? "Zuletzt online " + ago(Date.now() / 1000 - offlineSince) : "Noch nie online gesehen";
}
setInterval(tickOffline, 30000);

let trusted = false, authInfo = null, tokenMode = false;
const authHeaders = () => (token ? { Authorization: "Bearer " + token } : {});

async function fetchAuthInfo() {
  if (authInfo) return authInfo;
  try { authInfo = await (await fetch("api/auth/info")).json(); } catch (e) { authInfo = null; }
  return authInfo;
}

const hubLost = () => { $("badge").textContent = "keine Verbindung zum Hub"; $("badge").className = "state offline"; document.body.classList.add("lost"); window.dispatchEvent(new CustomEvent("pcc:lost")); };

// Start: Kopplungslink (#pair=…) einlösen, sonst gespeichertes Gerätetoken nutzen, sonst Ingress/Anmeldung.
// „&display“ am Link (Kopplung als Dauer-Display) merkt sich das Gerät, display.js öffnet dann gleich die Anzeige.
async function start() {
  if (!view) show("wait");
  const m = /^#pair=([^&]+)(&display)?$/.exec(location.hash);
  if (m) {
    history.replaceState(null, "", location.pathname + location.search);
    if (m[2]) store.set("pcc_display", "1");
    await finishLogin("api/pair/redeem", { code: decodeURIComponent(m[1]) });
    return;
  }
  if (token) { connect(); return; }
  const info = await fetchAuthInfo();
  if (!info) { // Hub nicht erreichbar
    hubLost();
    setTimeout(start, retry); retry = Math.min(retry * 2, 10000);
    return;
  }
  if (info.trusted) { trusted = true; connect(); return; }
  askToken("");
}

async function finishLogin(url, body) {
  $("loginmsg").textContent = "…";
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { $("token").value = ""; askToken(d.detail || ("Fehler " + r.status)); return; }
    token = d.token; trusted = false;
    store.set("pcc_ui_token", token); store.set("pcc_device_id", (d.device && d.device.id) || "");
    $("token").value = ""; $("loginmsg").textContent = "";
    connect();
  } catch (e) { askToken("Hub nicht erreichbar"); }
}

function connect() {
  if (!token && !trusted) { if ($("login").hidden) askToken(""); return; }
  const proto = location.protocol === "https:" ? "wss://" : "ws://";
  const base = location.pathname.replace(/[^/]*$/, "");
  ws = new WebSocket(proto + location.host + base + "ws?token=" + encodeURIComponent(token));
  let opened = false;
  ws.onopen = () => { opened = true; retry = 1000; lastMsgAt = Date.now(); };
  ws.onmessage = e => { lastMsgAt = Date.now(); onMessage(JSON.parse(e.data)); };
  ws.onclose = async () => {
    // Der Hub lehnt unbekannte Tokens schon beim Handshake ab (HTTP 403) – der Browser meldet dann
    // nur Code 1006. Deshalb per REST prüfen, ob die Anmeldung abgelehnt wurde.
    if (!opened) {
      try {
        const r = await fetch("api/status", { headers: authHeaders() });
        if (r.status === 401) {
          const had = !!token;
          trusted = false;
          askToken(had ? "Anmeldung abgelaufen oder Gerät entfernt. Bitte neu anmelden." : "");
          return;
        }
      } catch (e) { /* Hub nicht erreichbar */ }
    }
    hubLost();
    setTimeout(connect, retry); retry = Math.min(retry * 2, 10000);
  };
}

// Der Hub meldet sich alle 2,5 s (je PC). Nach einem WLAN-Aussetzer hält der Browser eine tote Verbindung oft minutenlang für offen;
// kommt so lange nichts, wird sie ersetzt. Wichtig für Dauer-Displays, die niemand neu lädt.
let lastMsgAt = 0;
const WS_SILENT_MS = 30000;
setInterval(() => {
  if (!ws || ws.readyState !== WebSocket.OPEN || Date.now() - lastMsgAt < WS_SILENT_MS) return;
  const dead = ws;
  ws = null;
  dead.onclose = null; dead.onmessage = null;
  try { dead.close(); } catch (e) { /* schon zu */ }
  hubLost();
  connect();
}, 5000);

async function askToken(msg) {
  token = ""; store.set("pcc_ui_token", ""); store.set("pcc_device_id", "");
  if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* schon zu */ } ws = null; }
  const info = await fetchAuthInfo();
  tokenMode = !(info && info.pin);
  renderLoginMode(info);
  $("loginmsg").textContent = msg || "";
  $("badge").textContent = "Anmeldung nötig"; $("badge").className = "state";
  show("login");
}

function renderLoginMode(info) {
  const pin = !tokenMode;
  $("loginhint").textContent = pin ? "PIN eingeben" : "Token eingeben";
  $("token").placeholder = pin ? "PIN" : "Token";
  $("token").inputMode = pin && info && info.pin_numeric ? "numeric" : "text";
  $("switchmode").hidden = !(info && info.pin);
  $("switchmode").textContent = pin ? "Stattdessen Token eingeben" : "Stattdessen PIN eingeben";
}
$("switchmode").onclick = () => { tokenMode = !tokenMode; renderLoginMode(authInfo); $("token").focus(); };
$("loginform").onsubmit = e => {
  e.preventDefault();
  const secret = $("token").value.trim();
  if (secret) finishLogin("api/login", { secret });
};
async function wakePc() {
  $("wakemsg").textContent = "Sende Magic Packet …";
  try {
    const r = await fetch(pcq("api/wake"), { method: "POST", headers: authHeaders() });
    $("wakemsg").textContent = r.ok ? "" : "Fehler: " + ((await r.json().catch(() => ({}))).detail || r.status);
    if (r.ok) buzz(20);
  } catch (e) { $("wakemsg").textContent = "Hub nicht erreichbar"; }
}
$("wake").onclick = wakePc;

/* ---------------- Fenster „Ansicht“: Design (design.js), Display-Helfer ---------------- */
function openView() {
  $("lock_note").hidden = lockAvailable();
  $("full").hidden = !document.documentElement.requestFullscreen;
  $("view_sheet").hidden = false;
}
$("view_close").onclick = () => { $("view_sheet").hidden = true; };
$("view_sheet").onclick = e => { if (e.target === $("view_sheet")) $("view_sheet").hidden = true; };

// Bildschirm anlassen: lockWanted merkt sich den Wunsch, denn der Browser gibt die Sperre frei, sobald die Seite verdeckt ist;
// beim Zurückkommen holt acquireLock() sie wieder. Die Wake-Lock-API gibt es nur über HTTPS (oder localhost).
let lockWanted = false;
const lockAvailable = () => !!(window.isSecureContext && navigator.wakeLock);
async function acquireLock() {
  if (!lockWanted || wakeLock || document.visibilityState !== "visible") return;
  try {
    const l = await navigator.wakeLock.request("screen");
    if (!lockWanted || wakeLock) { l.release().catch(() => {}); return; }
    wakeLock = l;
    l.addEventListener("release", () => { if (wakeLock === l) wakeLock = null; });
  } catch (e) { /* abgelehnt, z. B. Energiesparen: beim nächsten Sichtbarwerden erneut */ }
}
function holdScreen(on) {
  lockWanted = !!on && lockAvailable();
  document.querySelectorAll('#lock, [data-do="awake"]').forEach(b => { b.classList.toggle("on", lockWanted); b.setAttribute("aria-pressed", lockWanted); });
  $("lock").querySelector("span").textContent = lockWanted ? "Display bleibt an" : "Display anlassen";
  if (lockWanted) acquireLock();
  else if (wakeLock) { const l = wakeLock; wakeLock = null; l.release().catch(() => {}); }
  return lockWanted;
}
$("lock").onclick = () => { holdScreen(!lockWanted); if (!lockAvailable()) $("lock_note").hidden = false; };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") acquireLock(); });
function fullscreen() {
  $("view_sheet").hidden = true;
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  } catch (e) { /* nicht unterstützt */ }
}
$("full").onclick = fullscreen;

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
window.addEventListener("DOMContentLoaded", start);          // erst, wenn alle Skripte ihre Ereignisse abonniert haben
