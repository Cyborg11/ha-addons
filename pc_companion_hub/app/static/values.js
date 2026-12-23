"use strict";
// Live values of the PC for layouts, without a line of script: the markup says which value goes where, this file fills it in once a second.
//
//   <b data-value="gpu.temp"></b>             the number               <i data-unit="gpu.temp"></i>    its unit
//   <span data-text="ram.used"></span>        number and unit          <p data-if="gpu.mem_temp">      only there if the PC delivers it
//   <i data-fill="gpu.load"></i>              sets --v from 0 to 1: the style sheet makes a bar, a ring or a column of it
//   <div data-level="gpu.temp">               class lv-warn or lv-crit; with own limits: data-level="gpu.temp 70 82"
//   <canvas data-line="gpu.load gpu.temp">    the last two minutes as a line, colours --line1 and --line2
//   <div data-each="disks"><template>…        one copy of the template per drive, inside with data-value=".name"; also drives (temperatures) and cores
//
// Scripts of a design use the same table through PccData.
(function () {
  const pct = (a, b) => (b ? 100 * a / b : null), gib = mb => (mb == null ? null : mb / 1024), LIVE_S = 120;

  // of: value from the snapshot, full: full scale (makes data-fill and percent limits possible), warn/crit: limits in percent of the full
  // scale, or in the unit itself where the full scale is a plain number. line: name in the history of the hub.
  const V = {
    "gpu.name": { of: s => (s.gpu.name || "").replace(/^NVIDIA (GeForce )?|^AMD (Radeon )?/, "") },
    "gpu.load": { of: s => s.gpu.util_pct, unit: "%", full: 100, line: "gpu" },
    "gpu.temp": { of: s => s.gpu.temp_c, unit: "°C", full: 100, warn: 78, crit: 86, line: "temp" },
    "gpu.power": { of: s => s.gpu.power_w, unit: "W", full: s => s.gpu.power_limit_w, line: "power" },
    "gpu.power_limit": { of: s => s.gpu.power_limit_w, unit: "W" },
    "gpu.vram": { of: s => gib(s.gpu.vram_used_mb), unit: "GB", digits: 1, full: s => gib(s.gpu.vram_total_mb), warn: 92, crit: 97 },
    "gpu.vram_total": { of: s => gib(s.gpu.vram_total_mb), unit: "GB", digits: 1 },
    "gpu.vram_load": { of: s => pct(s.gpu.vram_used_mb, s.gpu.vram_total_mb), unit: "%", full: 100, warn: 92, crit: 97, line: "vram" },
    "gpu.clock": { of: s => s.gpu.clock_mhz, unit: "MHz" },
    "gpu.fan": { of: s => s.gpu.fan_pct, unit: "%", full: 100 },
    "gpu.fan_rpm": { of: s => s.sensors.gpu_fan_rpm, unit: "U/min" },
    "gpu.mem_temp": { of: s => s.sensors.gpu_mem_temp_c, unit: "°C", full: 120, warn: 95, crit: 105 },
    "cpu.load": { of: s => s.cpu.util_pct, unit: "%", full: 100, warn: 92, crit: 101, line: "cpu" },
    "cpu.temp": { of: s => s.cpu.temp_c, unit: "°C", full: 100, warn: 85, crit: 95 },
    "cpu.clock": { of: s => (s.cpu.freq_mhz == null ? null : s.cpu.freq_mhz / 1000), unit: "GHz", digits: 2 },
    "cpu.power": { of: s => s.sensors.cpu_power_w, unit: "W" },
    "cpu.threads": { of: s => (s.cpu.per_core_pct || []).length || null },
    "ram.used": { of: s => gib(s.ram.used_mb), unit: "GB", digits: 1, full: s => gib(s.ram.total_mb), warn: 92, crit: 97 },
    "ram.free": { of: s => (s.ram.total_mb ? gib(s.ram.total_mb - s.ram.used_mb) : null), unit: "GB", digits: 1 },
    "ram.total": { of: s => gib(s.ram.total_mb), unit: "GB" },
    "ram.load": { of: s => pct(s.ram.used_mb, s.ram.total_mb), unit: "%", full: 100, warn: 92, crit: 97, line: "ram" },
    "ram.temp": { of: s => s.sensors.ram_temp_c, unit: "°C", full: 100, warn: 75, crit: 85 },
    "net.down": { of: s => s.net.down_kbps, say: v => rate(v), line: "down" },
    "net.up": { of: s => s.net.up_kbps, say: v => rate(v), line: "up" },
    "disk.free": { of: s => (s.disks.length ? s.disks.reduce((a, d) => a + (d.free_gb || 0), 0) : null), say: v => fmtSize(v) },
    "pc.power": { of: s => (s.gpu.power_w || 0) + (s.sensors.cpu_power_w || 0) || null, unit: "W" },
    "pc.uptime": { of: s => s.uptime_s, say: v => span(v), whole: true },
    "pc.name": { of: s => s.host },
  };
  // Lists for data-each: how to get the items, and the values of one item (used as ".name" inside the template)
  const LIST = { disks: s => s.disks, drives: s => s.sensors.drives || [], cores: s => (s.cpu.per_core_pct || []).map(v => ({ load: v })) };
  const ITEM = {
    ".name": { of: d => d.mount || d.name },
    ".load": { of: d => (d.used_pct != null ? d.used_pct : d.load), unit: "%", full: 100, warn: 92, crit: 97 },
    ".free": { of: d => d.free_gb, say: v => fmtSize(v) },
    ".total": { of: d => d.total_gb, say: v => fmtSize(v) },
    ".temp": { of: d => d.temp_c, unit: "°C", full: 100, warn: 55, crit: 65 },
  };

  // One value ready to show: {value, unit, text, fill, percent}
  function look(def, s) {
    const v = def.of(s), none = v == null || v === "" || Number.isNaN(v), full = typeof def.full === "function" ? def.full(s) : def.full;
    if (none) return { none, value: "–", unit: "", text: "–", fill: 0, at: 0 };
    let value, unit = def.unit || "";
    if (def.say) { const t = def.say(v), i = def.whole ? -1 : t.lastIndexOf(" "); value = i < 0 ? t : t.slice(0, i); unit = i < 0 ? "" : t.slice(i + 1); }
    else value = typeof v === "number" ? de(v, def.digits || 0) : String(v);
    const fill = typeof v === "number" && full ? Math.max(0, Math.min(1, v / full)) : 0;
    return { none, value, unit, text: unit ? value + NB + unit : value, fill, at: typeof def.full === "function" ? 100 * fill : typeof v === "number" ? v : 0 };
  }

  /* ---------------- Filling in ---------------- */
  const KINDS = ["value", "unit", "text", "fill", "level", "if"];
  const put = (el, key, now) => { if (el[key] === now) return false; el[key] = now; return true; };         // touch the page only when something changed
  // Finds the marked elements once; the returned function paints them from a snapshot (or from one item of a list)
  function bind(root, table) {
    const jobs = [];
    for (const kind of KINDS) for (const el of root.querySelectorAll("[data-" + kind + "]")) {
      if (el.closest("[data-each]") && table === V) continue;
      const [key, warn, crit] = el.dataset[kind].trim().split(/\s+/), def = table[key];
      if (!def) { console.warn("data-" + kind + ": „" + key + "“ gibt es nicht, nur " + Object.keys(table).join(", ")); continue; }
      const lo = warn ? Number(warn) : def.warn, hi = crit ? Number(crit) : def.crit;
      jobs.push([def, {
        value: x => { if (put(el, "_t", x.value)) el.textContent = x.value; }, unit: x => { if (put(el, "_t", x.unit)) el.textContent = x.unit; }, text: x => { if (put(el, "_t", x.text)) el.textContent = x.text; },
        fill: x => { if (put(el, "_v", x.fill.toFixed(3))) el.style.setProperty("--v", el._v); },
        level: x => { const lv = x.none || lo === undefined ? "" : x.at >= hi ? "crit" : x.at >= lo ? "warn" : ""; if (put(el, "_l", lv)) { el.classList.toggle("lv-warn", lv === "warn"); el.classList.toggle("lv-crit", lv === "crit"); } },
        if: x => { if (el.hidden !== x.none) el.hidden = x.none; },
      }[kind]]);
    }
    return s => { const seen = new Map(); for (const [def, paint] of jobs) { if (!seen.has(def)) seen.set(def, look(def, s)); paint(seen.get(def)); } };
  }

  const lists = [...document.querySelectorAll("[data-each]")].map(box => {
    const tpl = box.querySelector("template"), get = LIST[box.dataset.each], rows = [];
    if (!tpl || !get) { console.warn("data-each: braucht ein <template> und eine Liste (" + Object.keys(LIST).join(", ") + ")"); return () => {}; }
    return s => {
      const items = get(s);
      if (rows.length !== items.length) {
        for (const r of rows.splice(0)) r.el.forEach(e => e.remove());
        for (let i = 0; i < items.length; i++) { const c = tpl.content.cloneNode(true), el = [...c.childNodes], paint = bind(c, ITEM); box.append(c); rows.push({ el, paint }); }
      }
      items.forEach((d, i) => rows[i].paint(d));
      if (box.dataset.optional !== undefined) box.hidden = !items.length;
    };
  });
  const paintAll = bind(document, V);

  /* ---------------- Lines ---------------- */
  const cvs = [...document.querySelectorAll("canvas[data-line]")].map(cv => ({ cv, defs: cv.dataset.line.trim().split(/\s+/).map(k => V[k]).filter(d => d && d.line) }));
  function draw({ cv, defs }) {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h || !defs.length) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1), c = cv.getContext("2d"), css = getComputedStyle(cv), get = (n, or) => css.getPropertyValue(n).trim() || or;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const t1 = Date.now() / 1000, pts = live.filter(p => p.t > t1 - LIVE_S - 2), fixed = defs.every(d => d.full === 100);
    const top = fixed ? 100 : Math.max(1, ...pts.flatMap(p => defs.map(d => p[d.line] || 0))) * 1.2, say = v => (defs[0].say ? defs[0].say(v) : de(v)), X = t => w * (1 - (t1 - t) / LIVE_S), Y = v => h - 4 - Math.min(1, v / top) * (h - 8);
    c.strokeStyle = get("--grid", "rgba(255,255,255,.07)"); c.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const y = Math.round(h * i / 4) + .5; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    defs.forEach((d, i) => {
      const line = pts.filter(p => p[d.line] != null).map(p => [X(p.t), Y(p[d.line])]), col = get("--line" + (i + 1), get("--chart-load", "#c98f2b"));
      if (line.length < 2) return;
      c.beginPath(); line.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = col; c.lineWidth = 2; c.lineJoin = "round"; c.stroke();
      if (i) return;                                                        // a soft area under the first line
      c.lineTo(line[line.length - 1][0], h); c.lineTo(line[0][0], h); c.closePath();
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, col); g.addColorStop(1, "transparent");
      c.globalAlpha = .28; c.fillStyle = g; c.fill(); c.globalAlpha = 1;
    });
    // numbers of the scale, with a rim in the colour of the ground: a line may run behind them
    c.fillStyle = get("--ink3", "#8a9990"); c.font = "11px " + get("--text", "system-ui,sans-serif"); c.strokeStyle = get("--front", "#111"); c.lineWidth = 3;
    const label = (t, x, y, side) => { c.textAlign = side; c.globalAlpha = .8; c.strokeText(t, x, y); c.globalAlpha = 1; c.fillText(t, x, y); };
    label(say(top), 6, 12, "left"); label(say(top / 2), 6, Math.round(h / 2) + 4, "left"); label(say(0), 6, h - 5, "left"); label("2 Min.", w - 6, h - 5, "right");
    const last = pts[pts.length - 1];
    if (last) cv.setAttribute("aria-label", "Letzte zwei Minuten, jetzt " + defs.map(d => (d.say ? d.say(last[d.line] || 0) : de(last[d.line] || 0) + " " + d.unit)).join(" und "));
  }
  const drawAll = () => cvs.forEach(draw);
  cvs.forEach(x => x.cv.setAttribute("role", "img"));

  /* ---------------- Data for everybody: last two minutes, history of the hub, busiest programs ---------------- */
  const live = [], kept = new Map();
  let primed = "", topKept = null;
  // The hub keeps a value every 30 s: with them the line does not start from nothing
  async function prime() {
    const pc = primed = current;
    try {
      const d = await PccData.history(1), first = live.length ? live[0].t : Date.now() / 1000;
      if (pc === current) live.unshift(...d.points.filter(p => p.t > Date.now() / 1000 - LIVE_S - 30 && p.t < first));
    } catch (e) { /* the line grows from now on */ }
  }
  const PccData = window.PccData = {
    live, LIVE_S,
    // {points: [{t, gpu, temp, power, vram, cpu, ram}], bucket_s}; asks the hub at most once a minute per PC and range
    history(hours, fresh) {
      const key = current + "|" + hours, old = kept.get(key);
      if (old && Date.now() - old.at < (fresh ? 1000 : 55000)) return old.job;
      const job = fetch(pcq("api/history?hours=" + hours), { headers: authHeaders() }).then(async r => { if (!r.ok) throw new Error("Fehler " + r.status); const d = await r.json(); return { points: d.points || [], bucket_s: d.bucket_s || 30 }; });
      kept.set(key, { at: Date.now(), job }); job.catch(() => kept.delete(key));
      return job;
    },
    // Programs with the highest load: {gpu, cpu, ram, disk, net}. The agent measures for 2 to 4 seconds, so callers share the answer.
    top() {
      if (topKept && topKept.pc === current && (topKept.busy || Date.now() - topKept.at < 6000)) return topKept.job;
      const me = topKept = { pc: current, busy: true, at: 0 };
      me.job = fetch(pcq("api/top?n=5"), { headers: authHeaders() }).then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.detail || "Fehler " + r.status); return d; }).finally(() => { me.busy = false; me.at = Date.now(); });
      me.job.catch(() => { if (topKept === me) topKept = null; });
      return me.job;
    },
    value: (key, snap) => look(V[key], tidy(snap)),
  };

  const tidy = s => ({ ...s, gpu: s.gpu || {}, cpu: s.cpu || {}, ram: s.ram || {}, net: s.net || {}, sensors: s.sensors || {}, disks: s.disks || [] });
  window.addEventListener("pcc:snap", e => {
    if (primed !== current) prime();
    const s = tidy(e.detail), p = { t: Date.now() / 1000 };
    for (const d of Object.values(V)) if (d.line) p[d.line] = d.of(s);
    live.push(p);
    while (live.length && live[0].t < p.t - LIVE_S - 32) live.shift();
    paintAll(s); lists.forEach(f => f(s)); drawAll();
  });
  window.addEventListener("pcc:layout", () => requestAnimationFrame(drawAll));
  window.addEventListener("resize", drawAll);
  const forget = () => { live.length = 0; primed = ""; };
  window.addEventListener("pcc:pc", forget);
  window.addEventListener("pcc:status", e => { if (e.detail !== "online") forget(); });
})();
