"use strict";
const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};
let token = store.get("pcc_ui_token") || "";
let ws, retry = 1000, wakeLock = null, tab = store.get("pcc_tab") || "dash";
const HIST = 120; // Sekunden Verlauf
const hist = { gpu: [], temp: [], cpu: [], ram: [], down: [], up: [] };
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const CIRC = 276.46;

/* ---------------- Ansichten ---------------- */
function show(view) {
  for (const id of ["login", "overview", "offline", "waking", "live"]) $(id).hidden = id !== view;
  $("tabs").hidden = view !== "live";
  $("pcbar").hidden = pcList.length < 2 || view === "login";
  document.body.classList.toggle("is-live", view === "live");
}

function showTab(name) {
  tab = (role === "view" ? ["dash", "tools", "gallery", "steam"] : ["dash", "tools", "ctrl", "files", "gallery", "steam", "claude"]).includes(name) ? name : "dash";
  store.set("pcc_tab", tab);
  document.querySelectorAll(".view").forEach(v => { v.hidden = v.dataset.view !== tab; });
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  if (tab === "dash") drawAll();
}
document.querySelectorAll("#tabs button").forEach(b => { b.onclick = () => showTab(b.dataset.tab); });

/* ---------------- Unterreiter (Steuerung: Steuern · Werkzeuge · Geräte & Protokoll) ---------------- */
let sub = store.get("pcc_sub") || "control";
function showSub(name) {
  const btn = document.querySelector('#subnav [data-sub="' + name + '"]');
  sub = btn && !btn.hidden ? name : "control";
  store.set("pcc_sub", sub);
  document.querySelectorAll(".subview").forEach(v => { v.hidden = v.dataset.sub !== sub; });
  document.querySelectorAll("#subnav button").forEach(b => { const on = b.dataset.sub === sub; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
}
document.querySelectorAll("#subnav button").forEach(b => { b.onclick = () => showSub(b.dataset.sub); });
showSub(sub);

/* ---------------- Formatierung ---------------- */
const n = (v, unit = "") => (v === null || v === undefined ? "–" : v + unit);
const gb = mb => (mb === null || mb === undefined ? "–" : (mb / 1024).toFixed(1));
function rate(kbps) {
  kbps = kbps || 0;
  return kbps >= 1000 ? (kbps / 1000).toFixed(1) + " Mbit/s" : Math.round(kbps) + " kbit/s";
}
const fmtSize = g => (g >= 1000 ? (g / 1024).toFixed(2).replace(".", ",") + " TB" : Math.round(g) + " GB");
function level(v, warn, crit) { return v >= crit ? "crit" : v >= warn ? "warn" : "ok"; }

/* ---------------- Ringe & Balken ---------------- */
function setRing(key, frac, text, lv) {
  const el = document.querySelector(`.ring[data-k="${key}"]`);
  const f = Math.max(0, Math.min(1, frac || 0));
  el.querySelector(".fg").style.strokeDashoffset = CIRC * (1 - f);
  el.classList.remove("lv-warn", "lv-crit");
  if (lv !== "ok") el.classList.add("lv-" + lv);
  el.querySelector("b").textContent = text;
}

function setBar(id, frac, lv) {
  const el = $(id);
  el.style.width = Math.max(0, Math.min(1, frac || 0)) * 100 + "%";
  el.style.setProperty("--b", `var(--${lv || "ok"})`);
}

/* ---------------- Verlaufsgrafiken ---------------- */
function spark(id, series, colors, max, fmt) {
  const cv = $(id);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,255,255,.06)"; ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const y = Math.round(h * i / 4) + .5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  const top = max || Math.max(1, ...series.flat()) * 1.2;
  ctx.fillStyle = "rgba(255,255,255,.38)"; ctx.font = "10px system-ui,sans-serif"; ctx.textAlign = "left";   // Achsenwerte
  const f = fmt || (v => Math.round(v));
  ctx.fillText(f(top), 6, 11); ctx.fillText(f(top / 2), 6, Math.round(h / 2) + 3); ctx.fillText(f(0), 6, h - 5);
  ctx.textAlign = "right"; ctx.fillText("−2 min", w - 6, 11);
  series.forEach((arr, si) => {
    if (arr.length < 2) return;
    const pts = arr.map((v, i) => [w * (i + HIST - arr.length) / (HIST - 1), h - 4 - Math.min(v / top, 1) * (h - 8)]);
    const col = css(colors[si]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
    if (si === 0) {
      ctx.lineTo(pts[pts.length - 1][0], h); ctx.lineTo(pts[0][0], h); ctx.closePath();
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, col + "55"); g.addColorStop(1, col + "00");
      ctx.fillStyle = g; ctx.fill();
    }
  });
}

function drawAll() {
  spark("g_gpu", [hist.gpu, hist.temp], ["--gpu", "--temp"], 100);
  spark("g_cpu", [hist.cpu], ["--cpu"], 100);
  spark("g_ram", [hist.ram], ["--ram"], 100);
  spark("g_net", [hist.down, hist.up], ["--net", "--disk"], 0, rate);
}

function push(key, v) {
  const a = hist[key];
  a.push(v || 0);
  if (a.length > HIST) a.shift();
}

/* ---------------- Rendern ---------------- */
let coreEls = [];
function renderCores(list) {
  const box = $("cores");
  if (coreEls.length !== list.length) {
    box.innerHTML = "";
    coreEls = list.map(() => box.appendChild(document.createElement("i")));
  }
  list.forEach((v, i) => { coreEls[i].style.height = Math.max(6, v) + "%"; });
}

function renderDisks(disks) {
  const box = $("disks");
  if (box.children.length !== disks.length) {
    box.innerHTML = disks.map((d, i) =>
      `<div class="disk"><div class="mh"><span>${d.mount}</span><b id="dv${i}"></b></div><div class="bar"><i id="db${i}"></i></div><small class="muted" id="ds${i}"></small></div>`).join("");
  }
  disks.forEach((d, i) => {
    $("dv" + i).textContent = d.used_pct + " %";
    $("ds" + i).textContent = d.total_gb != null && d.free_gb != null ? fmtSize(d.free_gb) + " frei von " + fmtSize(d.total_gb) : "";
    setBar("db" + i, d.used_pct / 100, level(d.used_pct, 85, 95));
  });
}

function render(s) {
  const g = s.gpu || {}, c = s.cpu || {}, r = s.ram || {}, net = s.net || {};
  $("host").textContent = s.host || "PC";
  const u = s.uptime_s || 0;
  $("sub").textContent = "Uptime " + (u >= 86400 ? Math.floor(u / 86400) + " d " : "") + Math.floor((u % 86400) / 3600) + " h " + Math.floor((u % 3600) / 60) + " min";

  setRing("gpu_temp", (g.temp_c || 0) / 100, n(g.temp_c), level(g.temp_c || 0, 70, 82));
  $("rs_temp").textContent = g.fan_pct != null ? "Lüfter " + g.fan_pct + " %" : "";
  setRing("gpu_util", (g.util_pct || 0) / 100, n(g.util_pct), level(g.util_pct || 0, 90, 101));
  $("rs_util").textContent = g.clock_mhz != null ? g.clock_mhz + " MHz" : "";
  const vf = g.vram_total_mb ? g.vram_used_mb / g.vram_total_mb : 0;
  setRing("vram", vf, g.vram_total_mb ? Math.round(vf * 100) : "–", level(vf * 100, 85, 95));
  $("rs_vram").textContent = g.vram_total_mb ? gb(g.vram_used_mb) + " / " + gb(g.vram_total_mb) + " GB" : "";

  $("gpu_name").textContent = (g.name || "").replace("NVIDIA GeForce ", "");
  const pf = g.power_limit_w ? (g.power_w || 0) / g.power_limit_w : 0;
  $("t_power").textContent = n(g.power_w, " W") + (g.power_limit_w ? " / " + g.power_limit_w + " W" : "");
  setBar("bar_power", pf, level(pf * 100, 85, 98));
  $("gpu_clock").textContent = n(g.clock_mhz, " MHz");
  const sn = s.sensors || {};
  $("gpu_fan").textContent = n(g.fan_pct, " %") + (sn.gpu_fan_rpm ? " · " + sn.gpu_fan_rpm + " U/min" : "");
  $("gpu_mem_box").hidden = sn.gpu_mem_temp_c == null;
  $("gpu_mem_temp").textContent = n(sn.gpu_mem_temp_c, " °C");
  $("cpu_pw_box").hidden = sn.cpu_power_w == null;
  $("cpu_power").textContent = n(sn.cpu_power_w, " W");
  $("ram_temp_box").hidden = sn.ram_temp_c == null;
  $("ram_temp").textContent = n(sn.ram_temp_c, " °C");
  const dt = $("drive_temps"), dr = sn.drives || [];
  dt.hidden = !dr.length;
  if (dr.length) {
    dt.replaceChildren(Object.assign(document.createElement("h4"), { textContent: "Temperatur" }));
    for (const d of dr) {
      const row = document.createElement("div"), nm = document.createElement("span"), val = document.createElement("b");
      row.className = "mh"; nm.textContent = d.name; val.textContent = n(d.temp_c, " °C"); val.className = "lv-" + level(d.temp_c, 50, 60);
      row.append(nm, val); dt.append(row);
    }
  }

  setRing("cpu_util", (c.util_pct || 0) / 100, n(c.util_pct != null ? Math.round(c.util_pct) : null), level(c.util_pct || 0, 85, 95));
  $("rs_cpu").textContent = c.freq_mhz != null ? (c.freq_mhz / 1000).toFixed(2) + " GHz" : "";
  setRing("cpu_temp", (c.temp_c || 0) / 100, n(c.temp_c), level(c.temp_c || 0, 75, 90));
  $("rs_cputemp").textContent = sn.cpu_power_w != null ? Math.round(sn.cpu_power_w) + " W" : "";
  $("cpu_val").textContent = n(c.util_pct != null ? Math.round(c.util_pct) : null);
  $("cpu_freq").textContent = c.freq_mhz != null ? (c.freq_mhz / 1000).toFixed(2) + " GHz" : "–";
  $("cpu_temp").textContent = n(c.temp_c, " °C");
  renderCores(c.per_core_pct || []);

  const rf = r.total_mb ? r.used_mb / r.total_mb : 0;
  setRing("ram", rf, r.total_mb ? Math.round(rf * 100) : "–", level(rf * 100, 85, 95));
  $("rs_ram").textContent = r.total_mb ? gb(r.used_mb) + " / " + gb(r.total_mb) + " GB" : "";
  $("ram_val").textContent = gb(r.used_mb);
  $("ram_of").textContent = "/ " + gb(r.total_mb) + " GB";
  setBar("bar_ram", rf, level(rf * 100, 85, 95));

  $("net_down").textContent = rate(net.down_kbps);
  $("net_up").textContent = rate(net.up_kbps);
  renderDisks(s.disks || []);

  push("gpu", g.util_pct); push("temp", g.temp_c); push("cpu", c.util_pct);
  push("ram", rf * 100); push("down", net.down_kbps); push("up", net.up_kbps);
  renderJob(s);
  window.dispatchEvent(new CustomEvent("pcc:snap", { detail: s }));
  if (tab === "dash") drawAll();
}

/* ---------------- Job-Status (KI-Tools) ---------------- */
const JOB_STATE = { queued: "wartet", running: "läuft", done: "fertig", error: "Fehler" };
let previewKey = "", previewUrl = null, previewBusy = false;

function fmtEta(sec) {
  if (sec == null) return "";
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return "noch " + (m ? m + ":" + String(s).padStart(2, "0") + " min" : s + " s");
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
    }
  } catch (e) { /* nächster Versuch beim nächsten Update */ }
  previewBusy = false;
}

// GPU-Sperre der KI-Tools (Phase 11.13): wer die GPU gerade hält; mit „Spiel hat Vorrang“ hält sie der Agent für das Spiel
function renderGpuLock(s) {
  const el = $("gpulock"), h = s.gpu_lock && s.gpu_lock.holder;
  el.hidden = !h;
  if (!h) return;
  const since = h.since ? new Date(h.since * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
  el.textContent = h.by_agent
    ? "🎮 " + h.owner + " hat Vorrang" + (since ? " seit " + since : "") + ": neue KI-Jobs warten"
    : "🔒 GPU belegt von " + h.owner + (since ? " seit " + since : "");
}

function renderJob(s) {
  renderGpuLock(s);
  const j = s.job, card = $("job");
  card.hidden = !j;
  if (!j) { previewKey = ""; return; }
  card.className = "panel job st-" + j.state;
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
    if (run.length) parts.push(run.length + " läuft");
    if (wait.length + (j.state === "queued" ? 1 : 0)) parts.push((wait.length + (j.state === "queued" ? 1 : 0)) + " wartet");
    if (fin && !parts.length) parts.push(fin + " fertig");
  }
  $("jmore").textContent = parts.join(", ");
  const q = $("jqueue");
  q.textContent = "";
  for (const w of wait.slice(0, 4)) {
    const row = document.createElement("div");
    row.textContent = "⏳ " + (w.position ? w.position + ". " : "") + w.tool + (w.title ? ": " + w.title : "") + " – wartet";
    q.append(row);
  }
  if (wait.length > 4) { const m = document.createElement("div"); m.textContent = "+ " + (wait.length - 4) + " weitere wartend"; q.append(m); }
  q.hidden = !wait.length;
  $("jimg").hidden = !j.has_preview;
  if (j.has_preview) loadPreview(j);
}

/* ---------------- Tools (Kachel-Hub) ---------------- */
// Feste Symbole (Option icon); ohne Symbol zeigt die Kachel den Anfangsbuchstaben
const TILE_ICONS = {
  ai: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
  bot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13h.01M14.5 13h.01M9.5 16h5"/>',
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  game: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3M15.5 12h.01M18 14h.01"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  drink: '<path d="M6 3h12l-1.5 17a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1zM6.5 8h11"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
};
const TILE_STATE = { up: "erreichbar", error: "antwortet mit Fehler", down: "nicht erreichbar", pc_off: "PC ist aus", waking: "PC startet …" };
let toolsKey = "";

function tileIcon(t) {
  const s = document.createElement("span");
  s.className = "ticon";
  if (TILE_ICONS[t.icon]) {
    s.innerHTML = '<svg viewBox="0 0 24 24">' + TILE_ICONS[t.icon] + "</svg>";       // nur feste Symbole, nie Text aus der Option
  } else {
    let h = 0;
    for (const ch of t.name) h = (h * 31 + ch.codePointAt(0)) % 360;
    s.style.background = "hsl(" + h + " 40% 28%)";
    s.textContent = [...t.name.trim()][0]?.toUpperCase() || "?";
  }
  if (t.state) { const i = document.createElement("i"); i.className = "t-" + t.state; s.appendChild(i); }
  return s;
}

function tileEl(t, u) {
  const off = t.state === "pc_off" || t.state === "waking";      // Seite läuft auf dem PC, der ist gerade nicht da: kein Link
  const el = document.createElement(off ? "div" : "a");
  el.className = "tile" + (off ? " off" : "");
  if (!off) { el.href = u.href; el.target = "_blank"; el.rel = "noopener"; }
  const d = document.createElement("div");
  d.className = "tbody";
  const b = document.createElement("b"); b.textContent = t.name;
  const sm = document.createElement("small");
  sm.textContent = (TILE_STATE[t.state] ? TILE_STATE[t.state] + " · " : "") + u.host;
  sm.title = u.host;
  d.append(b, sm);
  el.append(tileIcon(t), d);
  if (!off) el.insertAdjacentHTML("beforeend", '<svg class="go" viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg>');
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
    if (named) {
      const h = document.createElement("h4");
      h.className = "tgroup"; h.textContent = g || "Weitere";
      box.appendChild(h);
    }
    const grid = document.createElement("div");
    grid.className = "tiles";
    grid.append(...groups.get(g));
    box.appendChild(grid);
  }
}

// Reiter „Tools“: alle Kacheln. Offline-Seite: nur die, die nicht auf dem PC laufen (Home Assistant, NAS …);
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
const STATUS_TEXT = { online: "online", offline: "offline", waking: "startet" };
// Offline-Diagnose (Hub 0.41): PC antwortet über Tailscale, nur der Agent nicht. Gelb wie „startet“, Aufwecken hilft hier nicht.
const agentDown = m => !!m && m.status === "offline" && m.offline_reason === "agent_down";
const stateText = m => agentDown(m) ? "Agent aus" : (STATUS_TEXT[m.status] || m.status);
const stateClass = m => agentDown(m) ? "waking" : m.status;

// Nur-Ansicht-Geräte: Steuerung, Dateien und Aufwecken verschwinden (der Hub lehnt sie ohnehin ab)
function applyRole(r) {
  role = r || "full";
  document.body.classList.toggle("readonly", role === "view");
  if (role === "view" && (tab === "ctrl" || tab === "files")) showTab("dash");
}

// Bereiche zeigen, die der Agent meldet (data-feature); ältere Agenten ohne Zusatzfunktionen bleiben unverändert.
// pcc:features kommt mit jeder Statusmeldung (etwa jede Sekunde), pcc:featureschange nur, wenn sich PC oder Funktionsliste ändern:
// Wer beim Agenten nachfragt, hört auf pcc:featureschange, sonst ginge jede Sekunde eine Anfrage raus.
let featuresKey = null;
function setFeatures(list) {
  features = Array.isArray(list) ? list : [];
  document.querySelectorAll("[data-feature]").forEach(el => { el.hidden = !features.includes(el.dataset.feature); });
  const toolsSub = document.querySelector('#subnav [data-sub="tools"]');       // „Werkzeuge“ nur, wenn der Agent Prozesse oder Zwischenablage kann
  if (toolsSub) { toolsSub.hidden = !(features.includes("processes") || features.includes("clipboard")); showSub(sub); }
  if (((tab === "gallery" || tab === "steam") && !features.includes(tab)) || (tab === "claude" && !features.includes("claude_code"))) showTab("dash");
  window.dispatchEvent(new CustomEvent("pcc:features"));
  const key = current + "|" + features.join(",");
  if (key !== featuresKey) { featuresKey = key; window.dispatchEvent(new CustomEvent("pcc:featureschange")); }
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
  bar.hidden = pcList.length < 2 || !$("login").hidden;
  if (bar.hidden) return;
  bar.textContent = "";
  for (const p of [{ id: ALL, name: "Alle" }, ...pcList]) {
    const b = document.createElement("button");
    b.className = "chip" + (p.id === current ? " on" : "");
    if (p.id !== ALL) {
      const d = document.createElement("i");
      d.className = "dot st-" + ((states[p.id] || {}).status || "offline");
      b.append(d);
    }
    b.append(p.name || pcName(p.id));
    b.onclick = () => selectPc(p.id);
    bar.append(b);
  }
}

function selectPc(id) {
  if (id === current) return;
  current = id; store.set("pcc_pc", id);
  for (const k in hist) hist[k].length = 0;
  previewKey = ""; toolsKey = "";
  renderBar();
  window.dispatchEvent(new CustomEvent("pcc:pc", { detail: id }));
  if (id === ALL) { showOverview(); return; }
  if (states[id]) applyState(states[id]);
}

/* Übersicht: eine Karte je PC, wird an Ort und Stelle aktualisiert (damit Klicks nicht verloren gehen) */
const ovCards = {};
function showOverview() {
  show("overview");
  $("host").textContent = "Alle PCs"; $("sub").textContent = "";
  $("badge").textContent = "Übersicht"; $("badge").className = "badge";
  $("warn").hidden = true;
  renderOverview();
}

function ovCard(p) {
  const root = document.createElement("div");
  root.className = "panel pad ov";
  root.innerHTML = '<div class="ovhead"><i class="dot"></i><b class="ovname"></b><span class="ovstate"></span></div>'
    + '<div class="ovstats"></div><div class="ovjob" hidden></div>'
    + '<div class="row"><button class="ovopen primary">Öffnen</button><button class="ovwake" hidden>Aufwecken</button></div><div class="ovmsg"></div>';
  const c = { root, dot: root.querySelector(".dot"), name: root.querySelector(".ovname"), state: root.querySelector(".ovstate"),
    stats: root.querySelector(".ovstats"), job: root.querySelector(".ovjob"), wake: root.querySelector(".ovwake"), msg: root.querySelector(".ovmsg") };
  root.querySelector(".ovopen").onclick = () => selectPc(p.id);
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
    c.state.textContent = m ? stateText(m) + (st === "waking" && m.waking_left != null ? " (" + m.waking_left + " s)" : "") : "…";
    c.wake.hidden = !(m && st === "offline" && m.wol_configured && !agentDown(m));
    const s = m && m.snapshot;
    c.stats.textContent = "";
    if (st === "online" && s) {
      const g = s.gpu || {}, cpu = s.cpu || {}, r = s.ram || {};
      const vf = g.vram_total_mb ? Math.round(100 * g.vram_used_mb / g.vram_total_mb) : null;
      const rf = r.total_mb ? Math.round(100 * r.used_mb / r.total_mb) : null;
      for (const [label, val, lv] of [["GPU", n(g.util_pct, " %"), level(g.util_pct || 0, 90, 101)], ["Temp", n(g.temp_c, " °C"), level(g.temp_c || 0, 70, 82)],
        ["VRAM", n(vf, " %"), level(vf || 0, 85, 95)], ["CPU", n(cpu.util_pct != null ? Math.round(cpu.util_pct) : null, " %"), "ok"], ["RAM", n(rf, " %"), level(rf || 0, 85, 95)]]) {
        const d = document.createElement("div");
        d.className = "ovstat lv-" + lv;
        const sm = document.createElement("small"), b = document.createElement("b");
        sm.textContent = label; b.textContent = val;
        d.append(sm, b);
        c.stats.append(d);
      }
    }
    const j = s && s.job;
    c.job.hidden = !(st === "online" && j);
    if (!c.job.hidden) c.job.textContent = j.tool + ": " + (j.title || JOB_STATE[j.state] || j.state) + " · " + Math.round(j.progress * 100) + " % · " + (JOB_STATE[j.state] || j.state);
  }
}

/* ---------------- Verbindung ---------------- */
function onMessage(m) {
  if (m.pcs) { setPcs(m); return; }
  states[m.pc] = m;
  renderBar();
  if (current === ALL) { if ($("overview").hidden) showOverview(); else renderOverview(); return; }
  if (m.pc === current) applyState(m);
}

function applyState(m) {
  window.dispatchEvent(new CustomEvent("pcc:status", { detail: m.status }));
  window.dispatchEvent(new CustomEvent("pcc:state", { detail: m }));
  const badge = $("badge");
  badge.textContent = stateText(m);
  badge.className = "badge " + stateClass(m);
  $("warn").hidden = m.api_ok;
  setFeatures(m.features);
  renderTools(m.tools || []);
  if (m.status === "online") {
    restoreHistCard();
    if ($("live").hidden) { show("live"); showTab(tab); }
    if (m.snapshot) { render(m.snapshot); $("host").textContent = m.name || m.snapshot.host || "PC"; }
  } else if (m.status === "waking") {
    show("waking");
    $("host").textContent = m.name || m.host || "PC-Companion";
    $("sub").textContent = "";
    const left = m.waking_left ?? 0, total = m.waking_total || 120;
    $("countdown").textContent = "noch bis zu " + left + " s";
    $("wakebar").style.width = Math.max(4, Math.min(100, 100 * (1 - left / total))) + "%";
    $("wakebar").style.setProperty("--b", "var(--warn)");
    $("wakehint").textContent = m.wake_mode === "cold"
      ? "Kaltstart: Windows fährt hoch, meldet sich per Autologin an und startet dann den Agenten. Das dauert meist 1–3 Minuten."
      : "Magic Packet gesendet. Aus dem Energiesparmodus ist der PC meist nach wenigen Sekunden wieder da, nach Ruhezustand oder Herunterfahren dauert es länger.";
  } else {
    show("offline");
    $("host").textContent = m.name || m.host || "PC-Companion";
    $("sub").textContent = "";
    const down = agentDown(m);
    $("offtitle").textContent = down ? "Agent antwortet nicht" : "PC ist aus";
    $("wake").hidden = down;
    $("wake").disabled = !m.wol_configured;
    $("wakemsg").textContent = down ? "Der PC ist an und über Tailscale erreichbar, nur der Agent läuft nicht."
      : (m.wol_configured ? "" : "MAC-Adresse im Add-on nicht konfiguriert.");
    $("offhint").textContent = down
      ? "Nach einem Neustart startet der Agent erst mit der Anmeldung: am PC anmelden. Sonst in der Aufgabenplanung „PC-Companion Agent“ prüfen oder agent\\restart_agent.ps1 ausführen."
      : "Läuft der PC, aber der Agent nicht (Absturz, Neustart ohne Anmeldung), hilft Aufwecken nicht – dann am PC anmelden oder den Agenten starten.";
    paintOffline(m);
    for (const k in hist) hist[k].length = 0;
  }
}

/* ---------------- Offline-Seite: zuletzt gesehen, letzte Werte, Verlauf ---------------- */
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
    const bits = [["CPU", st.cpu, "%"], ["RAM", st.ram, "%"], ["GPU", st.gpu, "%"], ["GPU", st.temp, "°C"]].filter(b => b[1] != null);
    box.textContent = "Zuletzt: " + bits.map(b => b[0] + " " + b[1] + " " + b[2]).join(" · ");
  }
  $("offhist_btn").hidden = !offlineSince;
}
function tickOffline() {
  if ($("offline").hidden) return;
  $("offseen").textContent = offlineSince ? "Zuletzt online " + ago(Date.now() / 1000 - offlineSince) : "Noch nie online gesehen.";
}
setInterval(tickOffline, 30000);
const histHome = $("histcard").parentNode;
$("offhist_btn").onclick = () => {
  const card = $("histcard"), box = $("offhist");
  if (box.hidden) { box.hidden = false; box.appendChild(card); $("offhist_btn").textContent = "Verlauf ausblenden"; window.dispatchEvent(new CustomEvent("pcc:histshow")); }
  else { box.hidden = true; histHome.appendChild(card); $("offhist_btn").textContent = "Verlauf ansehen"; }
};
function restoreHistCard() {
  if ($("histcard").parentNode !== histHome) { $("offhist").hidden = true; histHome.appendChild($("histcard")); $("offhist_btn").textContent = "Verlauf ansehen"; }
}

let trusted = false, authInfo = null, tokenMode = false;
const authHeaders = () => (token ? { Authorization: "Bearer " + token } : {});

async function fetchAuthInfo() {
  if (authInfo) return authInfo;
  try { authInfo = await (await fetch("api/auth/info")).json(); } catch (e) { authInfo = null; }
  return authInfo;
}

// Start: Kopplungslink (#pair=…) einlösen, sonst gespeichertes Gerätetoken nutzen, sonst Ingress/Anmeldung.
// „&display“ am Link (Kopplung als Dauer-Display) merkt sich das Gerät, display.js öffnet dann gleich die Anzeige.
async function start() {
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
    $("badge").textContent = "Hub getrennt"; $("badge").className = "badge offline";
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
          askToken(had ? "Anmeldung abgelaufen oder Gerät entfernt – bitte neu anmelden." : "");
          return;
        }
      } catch (e) { /* Hub nicht erreichbar */ }
    }
    $("badge").textContent = "Hub getrennt"; $("badge").className = "badge offline";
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
  $("badge").textContent = "Hub getrennt"; $("badge").className = "badge offline";
  connect();
}, 5000);

async function askToken(msg) {
  token = ""; store.set("pcc_ui_token", ""); store.set("pcc_device_id", "");
  if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* schon zu */ } ws = null; }
  const info = await fetchAuthInfo();
  tokenMode = !(info && info.pin);
  renderLoginMode(info);
  $("loginmsg").textContent = msg || "";
  $("badge").textContent = "Anmeldung nötig"; $("badge").className = "badge offline";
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
$("wake").onclick = async () => {
  $("wakemsg").textContent = "Sende Magic Packet …";
  try {
    const r = await fetch(pcq("api/wake"), { method: "POST", headers: authHeaders() });
    $("wakemsg").textContent = r.ok ? "" : "Fehler: " + (await r.json()).detail;
  } catch (e) { $("wakemsg").textContent = "Hub nicht erreichbar"; }
};

/* ---------------- Display-Helfer ---------------- */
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
  $("lock").classList.toggle("on", lockWanted);
  if (!lockAvailable()) $("lock").title = "Display anlassen geht nur über HTTPS";
  if (lockWanted) acquireLock();
  else if (wakeLock) { const l = wakeLock; wakeLock = null; l.release().catch(() => {}); }
  return lockWanted;
}
$("lock").onclick = () => holdScreen(!lockWanted);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") acquireLock(); });
$("full").onclick = () => {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  } catch (e) { /* nicht unterstützt */ }
};
if (!document.documentElement.requestFullscreen) $("full").hidden = true;
window.addEventListener("resize", () => { if (tab === "dash" && !$("live").hidden) drawAll(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
show("login"); $("login").hidden = true; // bis zur ersten Statusmeldung nichts anzeigen
start();
