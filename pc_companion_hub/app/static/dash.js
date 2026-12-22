"use strict";
// The desk below the room: drawer fronts with the live values of every part, the four control keys and the page of the part that is open.
// Opening a part moves the camera there (stage.js); its page shows figures, charts (live or from the hub history) and who uses it.
(function () {
  const TITLE = { gpu: "Grafikkarte", cpu: "Prozessor", ram: "Arbeitsspeicher", disk: "Laufwerke", net: "Netzwerk", energy: "Strom", health: "Zustand", power: "Ein und aus", screen: "Bildschirm", audio: "Ton", input: "Eingabe" };
  const FRONTS = ["gpu", "cpu", "ram", "disk", "net", "energy", "health"], KEYS = ["power", "screen", "audio", "input"], ORDER = [...FRONTS, ...KEYS];
  const LIVE_S = 120, RANGES = [[0, "Live"], [1, "1 Std."], [6, "6 Std."], [24, "24 Std."], [168, "7 Tage"]];
  const dash = document.querySelector('[data-view="dash"]'), panes = $("panes"), fronts = $("fronts"), keys = $("keys");
  const strip = mk("nav", null, "strip"); strip.id = "strip"; strip.hidden = true; strip.setAttribute("aria-label", "Teile des PCs"); panes.before(strip);
  let part = "", snap = null, live = [], range = Number(store.get("pcc_range")) || 0, energy = null, issues = null, past = null;
  if (!RANGES.some(r => r[0] === range)) range = 0;

  const has = id => role === "full" || FRONTS.includes(id) || id === "screen";
  const pct = (a, b) => (b ? Math.round(100 * a / b) : null);

  /* ---------------- Fronts and keys ---------------- */
  const F = {};
  for (const id of FRONTS) {
    const b = mk("button", null, "front f-" + id), num = mk("span", null, "fnum"); b.type = "button"; b.dataset.part = id;
    const f = F[id] = { root: b, big: mk("b", "–"), unit: mk("i"), big2: mk("b"), unit2: mk("i"), sub: mk("span", "", "fsub"), extra: mk("span", null, "fextra") };
    num.append(f.big, f.unit, f.big2, f.unit2);
    b.append(mk("span", TITLE[id], "fname"), num, f.sub, f.extra);
    b.onclick = () => openPart(id);
    fronts.append(b);
  }
  for (const id of ["gpu", "cpu"]) { const c = document.createElement("canvas"); c.className = "spark"; F[id].extra.append(c); F[id].spark = c; }
  F.ram.bar = mk("i"); F.ram.extra.append(mk("span", null, "bar")); F.ram.extra.firstChild.append(F.ram.bar);
  for (const id of KEYS) {
    const b = mk("button", null, "key"); b.type = "button"; b.dataset.part = id; b.append(icon(id), mk("span", { power: "Ein/Aus", screen: "Bildschirm", audio: "Ton", input: "Eingabe" }[id]));
    b.onclick = () => openPart(id); keys.append(b);
  }
  const tie = t => String(t).replace(/(\d) (?=%|°C|[KMGT]B\b|W\b)/g, "$1\u00a0");                    // number and unit stay on one line
  function put(id, big, unit, sub, lv, big2, unit2) {
    const f = F[id];
    f.big.textContent = big; f.unit.textContent = unit || ""; f.big2.textContent = big2 || ""; f.unit2.textContent = unit2 || "";
    f.sub.textContent = sub || ""; f.root.classList.toggle("lv-warn", lv === "warn"); f.root.classList.toggle("lv-crit", lv === "crit");
  }
  const worst = (...l) => (l.includes("crit") ? "crit" : l.includes("warn") ? "warn" : "ok");

  function spark(cv, key, color) {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1), c = cv.getContext("2d");
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const t1 = Date.now() / 1000, pts = live.filter(p => p[key] != null).map(p => [w * (1 - (t1 - p.t) / LIVE_S), h - 2 - Math.min(1, p[key] / 100) * (h - 4)]);
    if (pts.length < 2) return;
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.strokeStyle = color; c.lineWidth = 1.75; c.lineJoin = "round"; c.stroke();
    c.lineTo(pts[pts.length - 1][0], h); c.lineTo(pts[0][0], h); c.closePath(); c.globalAlpha = .14; c.fillStyle = color; c.fill(); c.globalAlpha = 1;
  }

  const temp = v => (v == null ? "" : Math.round(v) + " °C"), watt = s => { const w = ((s.gpu || {}).power_w || 0) + ((s.sensors || {}).cpu_power_w || 0); return w ? Math.round(w) : null; };
  function paintFronts() {
    if (past) { paintPast(); return; }
    const s = snap; if (!s) return;
    const g = s.gpu || {}, c = s.cpu || {}, r = s.ram || {}, net = s.net || {}, d = s.disks || [], sn = s.sensors || {};
    const vf = pct(g.vram_used_mb, g.vram_total_mb), rf = pct(r.used_mb, r.total_mb);
    put("gpu", n(g.util_pct), "%", [g.power_w != null ? Math.round(g.power_w) + " W" : "", vf != null ? "Speicher " + vf + " %" : ""].filter(Boolean).join(", "), worst(level(g.temp_c || 0, 78, 86), level(vf || 0, 97, 101)), g.temp_c != null ? String(g.temp_c) : "", g.temp_c != null ? "°C" : "");
    put("cpu", n(c.util_pct != null ? Math.round(c.util_pct) : null), "%", c.freq_mhz != null ? de(c.freq_mhz / 1000, 1) + " GHz" : "", worst(level(c.temp_c || 0, 85, 95), level(c.util_pct || 0, 92, 101)), c.temp_c != null ? String(Math.round(c.temp_c)) : "", c.temp_c != null ? "°C" : "");
    put("ram", r.total_mb ? de(r.used_mb / 1024, 0) : "–", "GB", r.total_mb ? "von " + de(r.total_mb / 1024, 0) + " GB belegt" : "", level(rf || 0, 92, 97));
    F.ram.bar.style.width = (rf || 0) + "%";
    const free = d.reduce((a, x) => a + (x.free_gb || 0), 0);
    put("disk", d.length ? (free >= 1000 ? de(free / 1024, 1) : Math.round(free)) : "–", d.length ? (free >= 1000 ? "TB" : "GB") : "", d.length ? "frei auf " + d.length + (d.length === 1 ? " Laufwerk" : " Laufwerken") : "", "ok");
    const box = F.disk.extra;
    if (box.children.length !== d.length) { box.textContent = ""; for (let i = 0; i < Math.min(6, d.length); i++) { const b = mk("span", null, "bar"); b.append(mk("i")); box.append(b); } }
    d.slice(0, 6).forEach((x, i) => { const b = box.children[i]; if (!b) return; b.firstChild.style.width = x.used_pct + "%"; b.className = "bar lv-" + level(x.used_pct, 92, 97); b.title = x.mount + " " + x.used_pct + " % belegt"; });
    const mb = k => (k >= 1000 ? [de(k / 1000, k >= 1e5 ? 0 : 1), "Mbit/s"] : [String(Math.round(k || 0)), "kbit/s"]), [dv, du] = mb(net.down_kbps);
    put("net", dv, du, "Upload " + rate(net.up_kbps), "ok");
    const w = watt(s); put("energy", w == null ? "–" : String(w), w == null ? "" : "W", energy && energy.today ? "heute " + kwh(energy.today.kwh) + (energy.today.eur != null ? ", " + de(energy.today.eur, 2) + " €" : "") : "");
    paintHealth();
    spark(F.gpu.spark, "gpu", "#c98f2b"); spark(F.cpu.spark, "cpu", "#c98f2b");
    $("mini").textContent = ""; for (const [k, v] of [["GPU", n(g.util_pct, " %")], ["", temp(g.temp_c)], ["CPU", n(c.util_pct != null ? Math.round(c.util_pct) : null, " %")]]) if (v) { const x = mk("span", k ? k + " " : ""); x.append(mk("b", v)); $("mini").append(x); }
    $("mini").hidden = false;
    if (sn.gpu_fan_rpm === undefined) { /* older agents: no fan speed */ }
  }
  function paintHealth() {
    if (!issues) { put("health", "–", "", "Prüfung läuft"); return; }
    const bad = issues.filter(i => i.level === "bad").length, k = issues.length;
    put("health", k ? String(k) : "Gut", k ? (k === 1 ? "Hinweis" : "Hinweise") : "", k ? tie(issues[0].text) : "Nichts auffällig", bad ? "crit" : k ? "warn" : "ok");
  }
  // While travelling through the day the fronts show that moment
  function paintPast() {
    const p = past.p || {}, on = past.on, v = (x, u) => (on && x != null ? [String(Math.round(x)), u] : ["–", ""]);
    const [a, b] = v(p.gpu, "%"), [a2, b2] = v(p.temp, "°C"); put("gpu", a, b, on && p.power != null ? Math.round(p.power) + " W, Speicher " + Math.round(p.vram || 0) + " %" : "", "ok", on && p.temp != null ? a2 : "", on && p.temp != null ? b2 : "");
    put("cpu", ...v(p.cpu, "%"), "", "ok"); put("ram", ...v(p.ram, "%"), on ? "belegt" : "", "ok"); F.ram.bar.style.width = (on ? p.ram || 0 : 0) + "%";
    put("disk", "–", "", ""); put("net", "–", "", ""); put("energy", ...v(p.power, "W"), on ? "Grafikkarte" : ""); put("health", "–", "", "");
  }
  const kwh = v => (v == null ? "–" : v < 0.1 ? Math.round(v * 1000) + " Wh" : de(v, v >= 10 ? 1 : 2) + " kWh");

  // One line for the label next to the pointer in the room
  function brief(id) {
    const s = snap || {}, g = s.gpu || {}, c = s.cpu || {}, r = s.ram || {};
    return { gpu: () => n(g.util_pct, " %") + ", " + temp(g.temp_c), cpu: () => n(c.util_pct != null ? Math.round(c.util_pct) : null, " %") + (c.temp_c != null ? ", " + temp(c.temp_c) : ""), ram: () => gb(r.used_mb) + " von " + gb(r.total_mb) + " GB",
      disk: () => (s.disks || []).map(d => d.mount + " " + d.used_pct + " %").join("  "), net: () => "↓ " + rate((s.net || {}).down_kbps) + "  ↑ " + rate((s.net || {}).up_kbps), energy: () => n(watt(s), " W"), health: () => (issues ? (issues.length ? issues.length + (issues.length === 1 ? " Hinweis" : " Hinweise") : "Alles in Ordnung") : "") }[id]?.() || "";
  }

  /* ---------------- Notes: what needs attention ---------------- */
  function paintNotes() {
    const box = $("notes"); box.textContent = "";
    const add = (text, cls, label, fn) => { const d = mk("div", null, "note " + (cls || "")); d.append(mk("span", tie(text))); if (label) { const b = mk("button", label, "linkbtn"); b.type = "button"; b.onclick = fn; d.append(b); } box.append(d); };
    for (const i of (issues || []).slice(0, 2)) {
      const disk = /^disk-(full|low):/.test(i.id || "") && features.includes("steam");
      add(i.text, i.level === "bad" ? "bad" : "warn", disk ? "Aufräumen" : "Ansehen", () => { if (disk) { showTab("steam"); if (window.pccOpenCleanup) window.pccOpenCleanup(); } else openPart("health"); });
    }
    const p = snap && snap.power_plan;
    if (p && (p.timer || p.after_job)) add(p.timer ? { shutdown: "Der PC fährt in ", sleep: "Der PC geht in ", standby: "Der PC geht in " }[p.timer.mode] + span(p.timer.left_s) + { shutdown: " herunter.", sleep: " in den Ruhezustand.", standby: " in den Energiesparmodus." }[p.timer.mode] : "Nach dem letzten KI-Job geht der PC aus.", "", role === "full" ? "Ändern" : "", () => openPart("power"));
    noteKey = keyOf();
  }
  let noteKey = ""; const keyOf = () => { const p = snap && snap.power_plan; return JSON.stringify([(issues || []).map(i => i.text), p && p.timer ? Math.floor(p.timer.left_s / 60) : null, p && p.after_job ? 1 : 0, role]); };

  /* ---------------- Pages of the hardware parts ---------------- */
  const PAGE = {
    gpu: { figs: [["load", "Last"], ["temp", "Temperatur"], ["power", "Leistung"], ["vram", "Grafikspeicher"]], top: "gpu",
      charts: [{ label: "Last", unit: "%", max: 100, series: [{ key: "gpu", label: "Last", color: "load" }] }, { label: "Temperatur", unit: "°C", series: [{ key: "temp", label: "Temperatur", color: "temp" }] }, { label: "Leistung", unit: "W", series: [{ key: "power", label: "Leistung", color: "load" }] }, { label: "Grafikspeicher", unit: "%", max: 100, series: [{ key: "vram", label: "Grafikspeicher", color: "load" }] }] },
    cpu: { figs: [["load", "Last"], ["temp", "Temperatur"], ["clock", "Takt"], ["power", "Leistung"]], top: "cpu", charts: [{ label: "Last", unit: "%", max: 100, series: [{ key: "cpu", label: "Last", color: "load" }] }] },
    ram: { figs: [["used", "Belegt"], ["free", "Frei"], ["temp", "Temperatur"]], top: "ram", charts: [{ label: "Belegt", unit: "%", max: 100, series: [{ key: "ram", label: "Belegt", color: "load" }] }] },
    disk: { figs: [], top: "disk", charts: [] },
    net: { figs: [["down", "Download"], ["up", "Upload"]], top: "net", liveOnly: true, charts: [{ label: "Durchsatz", format: rate, axis: v => (v >= 1000 ? de(v / 1000) + " M" : de(v) + " k"), series: [{ key: "down", label: "Download", color: "load" }, { key: "up", label: "Upload", color: "alt" }] }] },
  };
  const TOP = {
    gpu: { val: r => r.gpu_pct, text: r => de(r.gpu_pct) + " %", sub: r => (r.vram_mb ? de(r.vram_mb) + " MB Speicher" : ""), max: 100 }, cpu: { val: r => r.cpu, text: r => de(r.cpu, 1) + " %", max: 100 },
    ram: { val: r => r.ram_mb, text: r => (r.ram_mb >= 1024 ? de(r.ram_mb / 1024, 1) + " GB" : de(r.ram_mb) + " MB") }, disk: { val: r => r.io_bps, text: r => bps(r.io_bps), sub: r => "liest " + bps(r.read_bps) + ", schreibt " + bps(r.write_bps) }, net: { val: r => r.conns, text: r => r.conns + (r.conns === 1 ? " Verbindung" : " Verbindungen") },
  };
  const bps = b => (b >= 1048576 ? de(b / 1048576, 1) + " MB/s" : de(b / 1024) + " KB/s");
  const P = {};
  for (const id of Object.keys(PAGE)) {
    const def = PAGE[id], root = panes.querySelector('[data-part="' + id + '"]'), kept = [...root.children], h = mk("h1", TITLE[id]), name = mk("span"), grid = mk("div", null, "pgrid"), main = mk("div", null, "pmain"), side = mk("div", null, "pside");
    h.append(" ", name);
    const p = P[id] = { root, name, figs: {}, group: new PccChart.Group(), list: mk("div", null, "rows toprows"), say: mk("p", "", "hint"), kv: mk("dl", null, "kv") };
    if (def.figs.length) { const f = mk("div", null, "figs g" + def.figs.length); for (const [k, label] of def.figs) { const d = mk("div", null, "fig"), b = mk("b", "–"), i = mk("i"), s = mk("small"); d.append(mk("span", label), b, i, s); p.figs[k] = { d, b, i, s }; f.append(d); } main.append(f); }
    if (id === "disk") { p.drives = mk("div", null, "drives"); main.append(p.drives); }
    if (id === "cpu") { p.cores = mk("div", null, "cores"); p.cores.setAttribute("role", "img"); main.append(p.cores); }
    if (def.charts.length) {
      p.range = mk("div", null, "seg range"); p.range.setAttribute("role", "group"); p.range.setAttribute("aria-label", "Zeitraum");
      if (!def.liveOnly) main.append(p.range);
      const c = mk("div", null, "charts c" + def.charts.length); p.charts = def.charts.map(o => { const x = p.group.add(o); c.append(x.el); return x; }); main.append(c);
    }
    side.append(p.kv, mk("h2", { gpu: "Wer benutzt sie gerade", cpu: "Wer rechnet gerade", ram: "Wer belegt ihn gerade", disk: "Wer liest und schreibt gerade", net: "Wer ist verbunden" }[id]), p.list, p.say, ...kept);
    grid.append(main, side); root.append(h, grid);
  }
  const fig = (id, k, value, unit, small, lv) => { const f = P[id].figs[k]; f.d.hidden = value == null; f.b.textContent = value == null ? "–" : value; f.i.textContent = unit || ""; f.s.textContent = small || ""; f.d.className = "fig lv-" + (lv || "ok"); };
  function kv(id, rows) { const dl = P[id].kv; dl.textContent = ""; for (const [k, v, lv] of rows) if (v != null && v !== "") { const d = mk("div", null, "lv-" + (lv || "ok")); d.append(mk("dt", k), mk("dd", v)); dl.append(d); } dl.hidden = !dl.children.length; }

  function paintPage() {
    const s = snap; if (!s || !PAGE[part]) return;
    const g = s.gpu || {}, c = s.cpu || {}, r = s.ram || {}, net = s.net || {}, sn = s.sensors || {};
    if (part === "gpu") {
      P.gpu.name.textContent = (g.name || "").replace("NVIDIA GeForce ", "");
      const vf = pct(g.vram_used_mb, g.vram_total_mb);
      fig("gpu", "load", n(g.util_pct), "%"); fig("gpu", "temp", n(g.temp_c), "°C", "", level(g.temp_c || 0, 78, 86)); fig("gpu", "power", g.power_w != null ? Math.round(g.power_w) : null, "W", g.power_limit_w ? "von " + Math.round(g.power_limit_w) + " W" : "");
      fig("gpu", "vram", g.vram_total_mb ? gb(g.vram_used_mb) : null, "GB", g.vram_total_mb ? "von " + gb(g.vram_total_mb) + " GB" : "", level(vf || 0, 92, 97));
      kv("gpu", [["Takt", g.clock_mhz != null ? de(g.clock_mhz) + " MHz" : null], ["Lüfter", g.fan_pct != null ? g.fan_pct + " %" + (sn.gpu_fan_rpm ? ", " + de(sn.gpu_fan_rpm) + " U/min" : "") : null], ["Speichertemperatur", sn.gpu_mem_temp_c != null ? Math.round(sn.gpu_mem_temp_c) + " °C" : null, level(sn.gpu_mem_temp_c || 0, 95, 105)], ["Belegt von", s.gpu_lock && s.gpu_lock.holder ? s.gpu_lock.holder.owner : null]]);
    } else if (part === "cpu") {
      const list = c.per_core_pct || [];
      P.cpu.name.textContent = list.length ? list.length + " Threads" : "";
      fig("cpu", "load", c.util_pct != null ? Math.round(c.util_pct) : null, "%"); fig("cpu", "temp", c.temp_c != null ? Math.round(c.temp_c) : null, "°C", "", level(c.temp_c || 0, 85, 95)); fig("cpu", "clock", c.freq_mhz != null ? de(c.freq_mhz / 1000, 2) : null, "GHz"); fig("cpu", "power", sn.cpu_power_w != null ? Math.round(sn.cpu_power_w) : null, "W");
      const box = P.cpu.cores; if (box.children.length !== list.length) { box.textContent = ""; list.forEach(() => { const i = mk("span"); i.append(mk("i")); box.append(i); }); }
      list.forEach((v, i) => { box.children[i].firstChild.style.height = Math.max(3, v) + "%"; }); box.setAttribute("aria-label", "Last je Thread, höchstens " + Math.round(Math.max(0, ...list)) + " %");
      kv("cpu", []);
    } else if (part === "ram") {
      const rf = pct(r.used_mb, r.total_mb);
      P.ram.name.textContent = r.total_mb ? de(r.total_mb / 1024, 0) + " GB" : "";
      fig("ram", "used", r.total_mb ? gb(r.used_mb) : null, "GB", rf != null ? rf + " %" : "", level(rf || 0, 92, 97)); fig("ram", "free", r.total_mb ? gb(r.total_mb - r.used_mb) : null, "GB"); fig("ram", "temp", sn.ram_temp_c != null ? Math.round(sn.ram_temp_c) : null, "°C");
      kv("ram", []);
    } else if (part === "net") {
      const f = k => (k >= 1000 ? [de(k / 1000, k >= 1e5 ? 0 : 1), "Mbit/s"] : [String(Math.round(k || 0)), "kbit/s"]);
      fig("net", "down", ...f(net.down_kbps)); fig("net", "up", ...f(net.up_kbps)); kv("net", []);
    } else if (part === "disk") {
      const box = P.disk.drives; box.textContent = "";
      for (const d of s.disks || []) {
        const row = mk("div", null, "drive lv-" + level(d.used_pct, 92, 97)), bar = mk("div", null, "bar"), i = mk("i"); i.style.width = d.used_pct + "%"; bar.append(i);
        const head = mk("div", null, "dhead"); head.append(mk("b", d.mount), mk("span", d.free_gb != null ? fmtSize(d.free_gb) + " frei" : "", "dfree"), mk("span", (d.total_gb != null ? "von " + fmtSize(d.total_gb) + ", " : "") + d.used_pct + " % belegt"));
        row.append(head, bar); box.append(row);
      }
      if (role === "full" && features.includes("steam") && (s.disks || []).some(d => d.used_pct >= 85)) { const b = mk("button", "Spiele aufräumen"); b.type = "button"; b.onclick = () => { showTab("steam"); if (window.pccOpenCleanup) window.pccOpenCleanup(); }; box.append(b); }
      kv("disk", (sn.drives || []).map(d => [d.name, d.temp_c != null ? Math.round(d.temp_c) + " °C" : null, level(d.temp_c || 0, 55, 65)]));
    }
    if (range === 0 || PAGE[part].liveOnly) drawCharts();
  }

  /* ---------------- Charts: live or history of the hub ---------------- */
  let hist = null, histAt = 0, histKey = "", busy = false;
  function paintRange() {
    const p = P[part]; if (!p || !p.range) return;
    p.range.textContent = "";
    for (const [h, label] of RANGES) { const b = mk("button", label, "segbtn" + (h === range ? " on" : "")); b.type = "button"; b.setAttribute("aria-pressed", h === range); b.onclick = () => { range = h; store.set("pcc_range", h); paintRange(); drawCharts(); loadHistory(); }; p.range.append(b); }
  }
  function drawCharts() {
    const p = P[part]; if (!p || !p.charts) return;
    const now = Date.now() / 1000;
    if (range === 0 || PAGE[part].liveOnly) { for (const c of p.charts) c.set(live.filter(q => q.t >= now - LIVE_S), now - LIVE_S, now, 45); return; }
    const ok = hist && histKey === current + "|" + range, pts = ok ? hist.points : [], gap = ok ? (hist.bucket_s || 30) * 2.5 : 60;
    for (const c of p.charts) { c.busy = !ok; c.el.classList.toggle("loading", !ok && busy); c.set(pts, now - range * 3600, now, gap); }
  }
  async function loadHistory() {
    if (range === 0 || !PAGE[part] || PAGE[part].liveOnly || !PAGE[part].charts.length) return;
    const key = current + "|" + range;
    if (histKey === key && Date.now() - histAt < 55000) return;
    busy = true;
    try { const r = await fetch(pcq("api/history?hours=" + range), { headers: authHeaders() }); if (r.ok) { hist = await r.json(); histKey = key; histAt = Date.now(); } } catch (e) { /* next round */ }
    busy = false; drawCharts();
  }

  /* ---------------- Who uses it (agent measures for 2 to 4 s) ---------------- */
  let top = null, topPc = "", topBusy = false;
  function paintTop() {
    const p = P[part]; if (!p) return;
    const kind = PAGE[part].top, T = TOP[kind], box = p.list, h = p.list.previousElementSibling;
    const ok = features.includes("top5"); h.hidden = box.hidden = p.say.hidden = !ok; if (!ok) return;
    box.textContent = "";
    if (!top || topPc !== current) { p.say.textContent = "Der PC misst, das dauert ein paar Sekunden …"; return; }
    const rows = kind === "net" ? top.net.items : top[kind] || [];
    p.say.textContent = kind === "gpu" && !top.gpu_available ? "Dieser PC liefert keine Werte je Programm." : !rows.length ? "Gerade nichts Auffälliges." : kind === "net" ? "Gesamt " + bps(top.net.total_bps) + ". Die Datenmenge je Programm gibt Windows nur mit Administratorrechten heraus, deshalb steht hier die Zahl der Verbindungen." : "Gleichnamige Prozesse sind zusammengefasst.";
    const max = T.max || Math.max(1, ...rows.map(T.val));
    for (const r of rows) {
      const d = mk("div", null, "toprow"), bar = mk("div", null, "bar"), i = mk("i"), name = mk("span", r.name + (r.count > 1 ? " ×" + r.count : ""));
      i.style.width = Math.max(1.5, Math.min(100, 100 * T.val(r) / max)) + "%"; bar.append(i);
      d.append(name, mk("b", T.text(r))); const sub = T.sub && T.sub(r); if (sub) d.append(mk("small", sub)); d.append(bar); box.append(d);
    }
  }
  async function loadTop() {
    if (topBusy || !features.includes("top5") || !PAGE[part]) return;
    topBusy = true;
    const pc = current;
    try { const r = await fetch(pcq("api/top?n=5"), { headers: authHeaders() }), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.detail || "Fehler " + r.status); top = d; topPc = pc; paintTop(); }
    catch (e) { if (P[part]) P[part].say.textContent = e.message; }
    topBusy = false;
  }

  /* ---------------- Open and close ---------------- */
  function paintStrip() {
    strip.textContent = "";
    const back = mk("button", null, "back"); back.type = "button"; back.append(icon("left"), mk("span", "Zimmer")); back.onclick = () => closePart(); strip.append(back);
    for (const id of ORDER) { if (!has(id)) continue; const b = mk("button", TITLE[id], id === part ? "on" : ""); b.type = "button"; b.dataset.part = id; if (id === part) b.setAttribute("aria-current", "true"); b.onclick = () => openPart(id); strip.append(b); }
    const on = strip.querySelector(".on"); if (on) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2);
  }
  function setPart(id) {
    if (id === part) return;
    if (window.PccRuler) PccRuler.live();
    const before = part, held = document.activeElement, keep = held && [fronts, keys, strip].some(e => e.contains(held)); part = id;
    dash.classList.toggle("focus", !!id); document.body.classList.toggle("focus", !!id);
    for (const e of [fronts, keys]) e.hidden = !!id;
    $("notes").hidden = !!id; strip.hidden = panes.hidden = !id;
    if (!id) $("scenebox").hidden = !$("scene_chips").children.length;
    else $("scenebox").hidden = true;
    for (const p of panes.children) p.hidden = p.dataset.part !== id;
    if (id) { paintStrip(); paintRange(); paintPage(); drawCharts(); paintTop(); }
    PccStage.focus(id);
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    layout();
    if (keep) { const f = id ? strip.querySelector(".on") : dash.querySelector('#fronts [data-part="' + before + '"], #keys [data-part="' + before + '"]'); if (f) f.focus({ preventScroll: true }); }      // keyboard: stay at the same thing
    if (id && before && P[id]) loadTop();
  }
  window.openPart = id => { if (!TITLE[id] || !has(id)) return; if (tab !== "dash") showTab("dash"); setPart(id); };
  window.closePart = () => setPart("");
  const step = d => { const l = ORDER.filter(has), i = l.indexOf(part); openPart(l[(i + d + l.length) % l.length]); };
  document.addEventListener("keydown", e => {
    if (!part || tab !== "dash" || view !== "live" || e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".sheet:not([hidden]), #viewer:not([hidden])") || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.closest("[role=slider], .barrow")) return;
    if (e.key === "Escape") closePart(); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1);
  });

  /* ---------------- Events ---------------- */
  for (const id of Object.keys(PAGE)) { watch(P[id].root, () => { loadTop(); loadHistory(); }, 8000); }
  // The hub keeps a value every 30 s: with them the live line does not start from nothing
  let primed = "";
  async function prime() {
    primed = current;
    try {
      const r = await fetch(pcq("api/history?hours=1"), { headers: authHeaders() }), first = live.length ? live[0].t : Date.now() / 1000;
      if (r.ok && primed === current) live = ((await r.json()).points || []).filter(p => p.t > Date.now() / 1000 - LIVE_S - 30 && p.t < first).concat(live);
    } catch (e) { /* the line grows from now on */ }
  }
  window.addEventListener("pcc:snap", e => {
    if (primed !== current) prime();
    const s = snap = e.detail, g = s.gpu || {}, r = s.ram || {}, net = s.net || {};
    live.push({ t: Date.now() / 1000, gpu: g.util_pct, temp: g.temp_c, power: g.power_w, vram: g.vram_total_mb ? 100 * g.vram_used_mb / g.vram_total_mb : null, cpu: (s.cpu || {}).util_pct, ram: r.total_mb ? 100 * r.used_mb / r.total_mb : null, down: net.down_kbps, up: net.up_kbps });
    while (live.length && live[0].t < Date.now() / 1000 - LIVE_S - 32) live.shift();
    if (tab !== "dash") return;
    if (part) paintPage(); else { paintFronts(); if (keyOf() !== noteKey) paintNotes(); }
    queueMicrotask(() => { $("screen_idle").hidden = !($("job").hidden && $("fpsbox").hidden); });
  });
  window.addEventListener("pcc:pc", () => { live = []; primed = ""; snap = null; hist = null; histKey = ""; top = null; energy = issues = null; closePart(); });
  window.addEventListener("pcc:status", e => { if (e.detail !== "online") { live = []; primed = ""; if (part) closePart(); } });
  window.addEventListener("pcc:layout", () => { if (tab === "dash" && view === "live") { if (part) { paintStrip(); requestAnimationFrame(drawCharts); } else paintFronts(); } });
  window.addEventListener("pcc:energy", e => { energy = e.detail; if (!part) paintFronts(); });
  window.addEventListener("pcc:issues", e => { issues = e.detail; if (!part) { paintFronts(); paintNotes(); } });
  window.addEventListener("pcc:featureschange", () => { keys.querySelectorAll("button").forEach(b => { b.hidden = !has(b.dataset.part); }); if (part) paintStrip(); paintNotes(); });

  window.PccDash = { has, brief, kwh, open: id => openPart(id), close: () => closePart(), next: step, get part() { return part; }, get energy() { return energy; },
    travel(p) { past = p; dash.classList.toggle("past", !!p); paintFronts(); } };
})();
