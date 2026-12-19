"use strict";
// Self test (PC-Companion Phase 12.6) in Steuerung › Geräte & Protokoll: read-only checks, nothing happens on the PC.
// Runs when the area opens and on "Erneut prüfen"; one row per check with a coloured dot and what to do.
(function () {
  const $ = id => document.getElementById(id);
  const list = $("st_list"), sum = $("st_sum"), btn = $("st_run");
  if (!list) return;
  const ctrl = document.querySelector('[data-view="ctrl"]');
  const sub = document.querySelector('.subview[data-sub="devices"]');
  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const WORD = { ok: "in Ordnung", warn: "Hinweis", bad: "Fehler", off: "nicht eingerichtet", skip: "nicht geprüft" };
  let active = false, running = false, runId = 0;

  function count(items, state) { return items.filter(i => i.state === state).length; }

  function render(d) {
    list.textContent = "";
    for (const it of d.items || []) {
      const r = mk("div", null, "strow " + it.state);
      const dot = mk("span", null, "stdot");
      dot.title = WORD[it.state] || it.state;
      const body = mk("div");
      body.append(mk("b", it.label), mk("div", it.text, "muted"));
      r.append(dot, body);
      list.append(r);
    }
    const items = d.items || [], bad = count(items, "bad"), warn = count(items, "warn");
    const head = bad || warn ? [bad ? bad + " Fehler" : "", warn ? warn + (warn === 1 ? " Hinweis" : " Hinweise") : ""].filter(Boolean).join(", ")
      : "Alles in Ordnung";
    const at = new Date(d.checked * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    sum.textContent = head + " · geprüft um " + at;
    sum.className = bad ? "stsum bad" : warn ? "stsum warn" : "stsum ok";
  }

  async function run() {
    if (running || role !== "full") return;
    running = true;
    const my = ++runId;
    btn.disabled = true;
    sum.textContent = "Prüfe …";
    sum.className = "muted";
    try {
      const r = await fetch(pcq("api/selftest"), { headers: authHeaders() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || ("Fehler " + r.status));
      if (my === runId) render(d);
    } catch (e) { if (my === runId) { sum.textContent = "Selbsttest fehlgeschlagen: " + e.message; sum.className = "stsum bad"; } }
    running = false;
    btn.disabled = false;
  }

  function sync() {
    const on = !ctrl.hidden && !sub.hidden;
    if (on === active) return;
    active = on;
    if (on) run();
  }
  btn.onclick = run;
  const mo = new MutationObserver(sync);
  mo.observe(ctrl, { attributes: true, attributeFilter: ["hidden"] });
  mo.observe(sub, { attributes: true, attributeFilter: ["hidden"] });
  // Another PC: forget the old rows and check again if the area is open.
  window.addEventListener("pcc:pc", () => { runId++; running = false; list.textContent = ""; active = false; sync(); });
})();
