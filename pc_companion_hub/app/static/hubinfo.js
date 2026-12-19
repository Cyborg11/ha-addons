"use strict";
// Hub version and update hint (PC-Companion Phase 12.5), below the agent status in Steuerung › Steuern › PC-Companion.
// Loads when the area opens, when the agent's feature list changes and every 10 minutes while open; the hub caches
// the Supervisor answer for a quarter of an hour.
(function () {
  const $ = id => document.getElementById(id);
  const box = $("hubinfo");
  if (!box) return;
  const ctrl = document.querySelector('[data-view="ctrl"]');
  const sub = document.querySelector('.subview[data-sub="control"]');
  let active = false, busy = false, timer = 0, seen = null;
  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const featureKey = () => (Array.isArray(features) ? features : []).join(",");

  function render(d) {
    box.textContent = "";
    const parts = [d.version || "Version unbekannt"];
    if (d.update_available && d.latest) parts.push("Update " + d.latest + " verfügbar");
    else if (d.update_available === false) parts.push("aktuell");
    if (d.auto_update) parts.push("aktualisiert sich selbst");
    const r = mk("div", null, "airow" + (d.update_available ? " warn" : ""));
    r.append(mk("span", "Hub", "muted"), mk("span", parts.join(" · ")));
    box.append(r);
    const extra = d.unknown_features || [];
    if (extra.length) {
      const how = d.update_available && d.latest ? "Hub auf " + d.latest + " aktualisieren."
        : d.update_available === false ? "Home Assistant kennt noch keine neuere Hub-Version und sucht regelmäßig selbst danach."
        : "Hub in Home Assistant aktualisieren.";
      box.append(mk("div", "Der Agent kann mehr, als dieser Hub zeigt (neu: " + extra.join(", ") + "). " + how, "aiwarn"));
    }
  }

  async function load() {
    if (busy) return;
    busy = true;
    seen = featureKey();
    try {
      const r = await fetch(pcq("api/hub"), { headers: authHeaders() });
      if (!r.ok) throw new Error("HTTP " + r.status);
      render(await r.json());
    } catch (e) { box.textContent = ""; }          // the version row is a hint only: no error text in the panel
    busy = false;
  }

  function sync() {
    const on = !ctrl.hidden && !sub.hidden;
    if (on === active) return;
    active = on;
    clearInterval(timer); timer = 0;
    if (on) { load(); timer = setInterval(() => { if (!document.hidden) load(); }, 600000); }
  }
  const mo = new MutationObserver(sync);
  mo.observe(ctrl, { attributes: true, attributeFilter: ["hidden"] });
  mo.observe(sub, { attributes: true, attributeFilter: ["hidden"] });
  window.addEventListener("pcc:pc", () => { box.textContent = ""; seen = null; active = false; sync(); });
  // pcc:features fires with every status message (about once a second): reload only when the list really changed.
  window.addEventListener("pcc:features", () => { if (active && featureKey() !== seen) load(); });
  sync();
})();
