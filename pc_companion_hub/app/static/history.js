"use strict";
// History of a value over hours and days, block "history". The hub collects the values, so it is there while the PC is off, too: then the
// block moves onto the page "PC ist aus" (#offhist), like the prompt inbox does.
(function () {
  const box = $("histcard"), home = box.parentNode, next = box.nextSibling, slot = $("offhist"), RANGES = [[1, "1 Std."], [6, "6 Std."], [24, "24 Std."], [168, "7 Tage"]];
  // key in the history: label, unit, full scale. The colours are up to the design: --chart-gpu, --chart-temp …
  const VALUES = { gpu: ["Grafikkarte", "%", 100], temp: ["Temperatur", "°C"], power: ["Leistung", "W"], vram: ["Grafikspeicher", "%", 100], cpu: ["Prozessor", "%", 100], ram: ["Arbeitsspeicher", "%", 100] };
  let hours = Number(store.get("pcc_hrange")) || 6, key = store.get("pcc_hmetric") || "gpu", data = null, busy = false, failed = false;
  if (!RANGES.some(r => r[0] === hours)) hours = 6;
  if (!VALUES[key]) key = "gpu";

  const group = new PccChart.Group(), charts = {};
  for (const [k, [label, unit, max]] of Object.entries(VALUES)) charts[k] = group.add({ label, unit, max, series: [{ key: k, label, color: k }] });

  function buttons(el, list, now, pick) {
    el.textContent = "";
    for (const [k, label] of list) { const b = mk("button", label, "segbtn" + (k === now ? " on" : "")); b.type = "button"; b.setAttribute("aria-pressed", k === now); b.onclick = () => pick(k); el.append(b); }
  }
  function controls() {
    buttons($("h_range"), RANGES, hours, k => { hours = k; store.set("pcc_hrange", k); data = null; controls(); draw(); load(); });
    buttons($("h_metric"), Object.entries(VALUES).map(([k, v]) => [k, v[0]]), key, k => { key = k; store.set("pcc_hmetric", k); controls(); draw(); });
  }
  function draw() {
    const c = charts[key], now = Date.now() / 1000;
    if ($("h_chart").firstChild !== c.el) $("h_chart").replaceChildren(c.el);
    c.busy = busy; c.el.classList.toggle("loading", busy && !data);
    c.set(data ? data.points : [], now - hours * 3600, now, ((data && data.bucket_s) || 30) * 2.5);
  }
  async function load() {
    const want = hours, pc = current;
    busy = true; draw();
    try { const d = await PccData.history(want); if (want === hours && pc === current) data = d; } catch (e) { /* next round */ }
    if (want === hours && pc === current) { busy = false; draw(); }
  }

  function place() {
    const to = view === "offline" ? slot : home;
    if (box.parentNode !== to) { if (to === home) home.insertBefore(box, next); else slot.append(box); }
  }
  controls();
  const area = watch(box, load, 60000);
  window.addEventListener("pcc:layout", () => { const was = box.parentNode; place(); if (box.parentNode !== was) area.again(); });
  window.addEventListener("pcc:pc", () => { data = null; area.again(); });
})();
