"use strict";
// Hub version and update hint (PC-Companion Phase 12.5), below the agent status in System › PC-Companion.
// Loads when the area opens, when the agent's feature list changes and every 10 minutes while open; the hub caches
// the Supervisor answer for a quarter of an hour.
(function () {
  const $ = id => document.getElementById(id);
  const box = $("hubinfo");
  if (!box) return;
  let busy = false, known = null;
  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const featureKey = () => (Array.isArray(features) ? features : []).join(",");

  function render(d) {
    box.textContent = "";
    const parts = [d.version || "Version unbekannt"];
    if (d.update_available && d.latest) parts.push("Update " + d.latest + " verfügbar");
    else if (d.update_available === false) parts.push("aktuell");
    if (d.auto_update) parts.push("aktualisiert sich selbst");
    const r = mk("div", null, "airow" + (d.update_available ? " warn" : ""));
    r.append(mk("span", "Hub", "muted"), mk("span", parts.join(", ")));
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
    known = featureKey();
    try {
      const r = await fetch(pcq("api/hub"), { headers: authHeaders() });
      if (!r.ok) throw new Error("HTTP " + r.status);
      render(await r.json());
    } catch (e) { box.textContent = ""; }          // the version row is a hint only: no error text in the panel
    busy = false;
  }

  const area = watch(box, load, 600000);
  window.addEventListener("pcc:pc", () => { box.textContent = ""; known = null; area.again(); });
  // pcc:features fires with every status message (about once a second): reload only when the list really changed.
  window.addEventListener("pcc:features", () => { if (area.on && featureKey() !== known) load(); });
})();
