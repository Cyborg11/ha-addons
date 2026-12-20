"use strict";
// Agent-Status (PC-Companion Phase 11.4): Version, alter Stand, Laufzeit, Takt, LHM, MQTT, Auto-Update, letzte Meldungen.
// Steht unter Steuerung › Steuern im Bereich „PC-Companion“, nur mit Vollzugriff und Agent-Feature agent_status. Abfrage alle 60 s.
(function () {
  const $ = id => document.getElementById(id);
  const box = $("agentinfo");
  if (!box) return;
  let timer = 0, busy = false;
  const opened = {};                              // aufgeklappte Details je Klasse, bleiben beim Neuaufbau (jede Minute) offen
  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const dur = s => s < 90 ? s + " Sek." : s < 5400 ? Math.round(s / 60) + " Min." : s < 172800 ? Math.round(s / 3600) + " Std." : Math.round(s / 86400) + " Tage";
  const when = t => new Date(t * 1000).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const REASON = { upload: "Upload läuft", remote: "Fernbedienung offen", job: "KI-Job läuft" };
  // Warum ein laufendes LHM nicht antwortet (Agent Phase 12.4, Wächter)
  const LHM_HINT = { webserver: "läuft, aber Webserver aus", hung: "läuft, antwortet aber nicht" };
  const LHM_SHORT_S = 60;                          // kürzere Aussetzer überbrückt der Agent mit dem letzten Wert
  // Teile des Sammel-Loops (Agent Phase 12.3, loop.parts); ältere Agenten liefern keine, dann fehlen die Zeilen.
  const PART = { wait: "Warten auf Thread", system: "CPU und RAM", net: "Netz", disks: "Laufwerke", gpu: "GPU (NVML)", lhm: "LHM",
    gpu_lock: "GPU-Sperre", steam: "Steam", fps: "FPS", jobs: "Jobs", rest: "Rest" };
  const ms = v => v == null ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: v < 10 ? 1 : 0 }) + " ms";
  const upTo = p => " · bis " + ms(p.max_ms) + (p.slow ? " · " + p.slow + "× am längsten" : "");

  function row(label, value, cls) {
    const r = mk("div", null, "airow" + (cls ? " " + cls : ""));
    r.append(mk("span", label, "muted"), mk("span", value));
    return r;
  }

  function fold(cls, title) {
    const det = mk("details", null, cls);
    det.open = !!opened[cls];
    det.addEventListener("toggle", () => { opened[cls] = det.open; });
    det.append(mk("summary", title));
    return det;
  }

  function render(d) {
    box.textContent = "";
    if (d.stale) {
      const w = mk("div", "Der Agent läuft noch mit einem älteren Stand (" + ((d.version || {}).commit || "?") + "), im Ordner liegt " + (d.head || "?") +
        ". „Agent neu starten“ übernimmt ihn; das Auto-Update macht das sonst beim nächsten Lauf.", "aiwarn");
      box.append(w);
    }
    const v = d.version ? d.version.commit + " vom " + new Date(d.version.date).toLocaleDateString("de-DE") : "unbekannt";
    box.append(row("Agent", v + " · Python " + d.python));        // „Hub“ mit seiner Version steht darunter (hubinfo.js)
    box.append(row("Läuft seit", dur(d.uptime_s) + " (" + when(d.started) + ")"));
    const loop = d.loop || {};
    box.append(row("Takt", loop.period_s != null ? loop.period_s.toFixed(2) + " s je Messung" + (loop.slow ? " · " + loop.slow + "× zu langsam" : "") : "–",
      loop.period_s != null && d.interval_s && loop.period_s > d.interval_s * 1.5 ? "bad" : ""));
    const parts = Object.entries(loop.parts || {}).filter(([, p]) => p && p.max_ms != null);
    if (parts.length) {
      // Vorn steht, wer am häufigsten einen zu langsamen Durchlauf verursacht hat, sonst der mit der längsten Dauer.
      const [name, top] = parts.slice().sort(([, a], [, b]) => (b.slow - a.slow) || (b.max_ms - a.max_ms))[0];
      box.append(row("Langsamster Teil", (PART[name] || name) + upTo(top)));
      const det = fold("aiparts", "Messung je Teil (zuletzt · längste seit dem Start)");
      for (const [n, p] of parts) det.append(row(PART[n] || n, ms(p.ms) + upTo(p)));
      box.append(det);
    }
    const l = d.lhm || {};
    const gap = l.ok === false && l.down_for_s != null && l.down_for_s < LHM_SHORT_S;    // ältere Agenten liefern keine Dauer
    const lhm = [!l.enabled ? "aus" : l.ok ? "verbunden" : gap ? "kurzer Aussetzer"
      : l.ok === false ? (LHM_HINT[l.hint] || "nicht erreichbar") + (l.since ? " seit " + when(l.since) : "") : "…"];
    if (l.enabled && l.outages) lhm.push(l.outages + " Aussetzer, zusammen " + dur(l.down_s || 0));
    if (l.enabled && l.restarts) lhm.push(l.restarts + "× neu gestartet");
    box.append(row("LibreHardwareMonitor", lhm.join(" · "), l.enabled && l.ok === false && !gap ? "bad" : ""));
    box.append(row("GPU (NVML)", d.nvml && d.nvml.ok ? (d.nvml.gpu || "ok") + (d.nvml.reinits ? " · " + d.nvml.reinits + "× neu verbunden" : "") : "keine Werte", d.nvml && d.nvml.ok ? "" : "bad"));
    box.append(row("MQTT", !d.mqtt ? "aus" : d.mqtt.connected ? "verbunden" : "getrennt", d.mqtt && !d.mqtt.connected ? "bad" : ""));
    const u = d.update || {};
    box.append(row("Auto-Update", u.last || "noch kein Eintrag", u.failed_commit ? "bad" : ""));
    if (u.failed_commit) box.append(row("", "Commit " + u.failed_commit + " startete nicht und wird übersprungen.", "bad"));
    if (d.busy) box.append(row("Beschäftigt", (d.busy_reasons || []).map(r => REASON[r] || r).join(", ") + " – Neustarts durch das Auto-Update warten"));
    const errs = d.errors || [];
    if (errs.length) {
      const det = fold("aierrs", "Letzte Meldungen (" + errs.length + ")");
      for (const e of errs.slice(0, 10)) det.append(mk("div", when(e.t) + " · " + e.level + " · " + e.msg, e.level === "WARNING" ? "muted" : "bad"));
      box.append(det);
    }
  }

  async function load() {
    if (busy || role !== "full" || !features.includes("agent_status")) return;
    busy = true;
    try {
      const r = await fetch(pcq("api/agent"), { headers: authHeaders() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || ("Fehler " + r.status));
      render(d);
    } catch (e) { box.textContent = ""; box.append(mk("div", "Agent-Status nicht abrufbar: " + e.message, "muted")); }
    busy = false;
  }

  const ctrl = document.querySelector('[data-view="ctrl"]');
  const sub = document.querySelector('.subview[data-sub="control"]');
  // pcc:features kommt mit jeder Statusmeldung (etwa jede Sekunde): nur neu laden, wenn der Bereich auf- oder zugeht,
  // sonst fragte die Ansicht den Agenten jede Sekunde und klappte offene Details wieder zu.
  let active = false;
  function sync() {
    const show = role === "full" && features.includes("agent_status");
    box.hidden = !show;
    const on = show && !ctrl.hidden && !sub.hidden;
    if (on === active) return;
    active = on;
    clearInterval(timer); timer = 0;
    if (on) { load(); timer = setInterval(() => { if (!document.hidden) load(); }, 60000); }
  }
  const mo = new MutationObserver(sync);
  mo.observe(ctrl, { attributes: true, attributeFilter: ["hidden"] });
  mo.observe(sub, { attributes: true, attributeFilter: ["hidden"] });
  window.addEventListener("pcc:pc", () => { box.textContent = ""; active = false; sync(); });
  window.addEventListener("pcc:features", sync);
})();
