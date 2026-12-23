"use strict";
// Gesundheit & Statistik (Phase 10.7), Baustein health. Die Auswertung macht der Hub bzw. der Agent; hier wird nur angezeigt.
// Die Hinweise gehen als pcc:issues auch an das Design; was sie außerhalb des Bausteins braucht, trägt data-needs="health".
(function () {
  const dur = m => (m >= 60 ? de(m / 60, 1) + " Std." : Math.round(m) + " Min.");
  const row = (left, right) => { const d = mk("div"); d.append(mk("span", left), mk("b", right)); return d; };
  const day = iso => new Date(iso + "T12:00:00");

  async function get(path) {
    const r = await fetch(pcq(path), { headers: authHeaders() });
    return r.ok ? r.json() : null;
  }

  async function check() {                                                     // nur Laufwerke, Temperaturen und Dienste: schnell, daher auch ohne offenen Baustein
    const hc = await get("api/health-check").catch(() => null);
    if (!hc) return;
    const ready = hc.supported !== false && hc.checked != null, list = hc.issues || [], box = $("mon_issues");
    window.dispatchEvent(new CustomEvent("pcc:issues", { detail: ready ? list : hc.supported === false ? [] : null }));
    box.textContent = "";
    if (hc.supported === false) box.append(mk("p", "Der Agent kann noch keine Gesundheitsprüfung. Bitte aktualisieren.", "hint"));
    else if (hc.checked == null) box.append(mk("p", "Die erste Prüfung läuft …", "hint"));
    else if (!list.length) box.append(mk("p", "Alles in Ordnung."));
    for (const i of list) {
      const line = mk("div", null, "note " + (i.level === "bad" ? "bad" : "warn"));
      line.append(mk("span", i.text));
      if (/^disk-(full|low):/.test(i.id || "") && features.includes("steam") && role === "full") {      // volles Laufwerk: direkt zum Aufräumen
        const b = mk("button", "Aufräumen", "linkbtn"); b.type = "button";
        b.onclick = () => { showTab("steam"); if (window.pccOpenCleanup) window.pccOpenCleanup(); };
        line.append(b);
      }
      box.append(line);
    }
    const sm = $("mon_disks");
    sm.textContent = "";
    for (const d of hc.disks || []) sm.append(row(d.mount + " mit " + fmtSize(d.total_gb), fmtSize(d.free_gb) + " frei"));
    for (const s of hc.smart || []) sm.append(row(s.name, { Healthy: "gesund", Warning: "Warnung", Unhealthy: "defekt" }[s.health] || s.health || "–"));
    if (hc.gpu_driver) sm.append(row("Grafiktreiber", hc.gpu_driver));
    if (hc.uptime_days != null) sm.append(row("Läuft seit", Math.floor(hc.uptime_days) < 1 ? "heute" : Math.floor(hc.uptime_days) + (Math.floor(hc.uptime_days) === 1 ? " Tag" : " Tagen")));
  }

  async function stats() {                                                     // nur, solange der Baustein zu sehen ist
    const st = await get("api/stats").catch(() => null);
    if (!st) return;
    const last = st.games_weekly[st.games_weekly.length - 1];
    PccChart.bars($("mon_games"), st.games_weekly.map((w, i, a) => ({ value: w.minutes, now: i === a.length - 1, label: day(w.week).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }),
      title: "Woche ab " + day(w.week).toLocaleDateString("de-DE", { day: "numeric", month: "long" }) + ": " + dur(w.minutes) + (w.top ? ", meist " + w.top : "") })),
      "Diese Woche " + dur(last.minutes) + (last.top ? ", am meisten " + last.top + " (" + dur(last.top_minutes) + ")" : "") + ".");
    const j = $("mon_jobs");
    j.textContent = "";
    for (const t of st.jobs.trend) j.append(row(t.tool, dur(t.recent_min) + ", vorher " + dur(t.before_min)));
    for (const x of st.jobs.jobs.slice(0, 6)) j.append(row(x.name, dur(x.minutes)));
    if (!st.jobs.jobs.length) j.append(mk("p", "Noch keine KI-Jobs erfasst.", "empty"));
    PccChart.bars($("mon_usage"), st.usage.map((d, i, a) => ({ value: d.gpu_avg || 0, now: i === a.length - 1, label: day(d.day).toLocaleDateString("de-DE", { weekday: "short" }).slice(0, 2),
      title: day(d.day).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }) + ": " + (d.gpu_avg == null ? "keine Daten" : "im Mittel " + Math.round(d.gpu_avg) + " %, ausgelastet " + dur(d.busy_min)) })), "Mittlere Last an Tagen, an denen der PC lief.");
  }

  const areas = [watch('#monbox, [data-needs~="health"]', check, 120000), watch($("monbox"), stats, 120000)];
  window.addEventListener("pcc:pc", () => areas.forEach(a => a.again()));
})();
