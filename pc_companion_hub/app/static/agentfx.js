"use strict";
// Zusatzfunktionen des Agenten (Phase 8): Energie-Plan, Programme, Prozesse, Zwischenablage, Screenshot, Job-Abbruch und -Verlauf.
// Die Bereiche erscheinen nur, wenn der Agent die Funktion in /health meldet (data-feature im HTML).
(function () {
  const $ = id => document.getElementById(id);

  async function call(path, method, body) {
    const r = await fetch(pcq(path), {
      method: method || "GET",
      headers: Object.assign({ "Content-Type": "application/json" }, authHeaders()),
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || ("Fehler " + r.status));
    return d;
  }

  const row = (cls) => { const d = document.createElement("div"); d.className = cls; return d; };
  const mm = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? h + " Std. " + String(m).padStart(2, "0") + " Min." : m + " Min. " + String(s % 60).padStart(2, "0") + " s"; };
  const MODE = { shutdown: "herunterfahren", sleep: "in den Ruhezustand", standby: "in den Energiesparmodus" };

  /* ---------------- Energie-Plan ---------------- */
  let mode = store.get("pcc_plan_mode") || "shutdown";
  if (!MODE[mode]) mode = "shutdown";

  function renderPlan(p) {
    const parts = [];
    if (p && p.timer) parts.push("PC wird in " + mm(p.timer.left_s) + " " + MODE[p.timer.mode] + ".");
    if (p && p.after_job) {
      const a = p.after_job;
      parts.push(a.waiting_for === "job" ? "Nach dem nächsten KI-Job: " + MODE[a.mode] + " (wartet auf einen Job)."
        : "Nach dem letzten KI-Job: " + MODE[a.mode] + (a.grace_left_s != null ? ", in " + a.grace_left_s + " s, falls kein weiterer Job startet." : " (läuft noch)."));
    }
    $("plan_state").textContent = parts.length ? parts.join(" ") : "Kein Plan aktiv.";
    $("plan_state").className = parts.length ? "on" : "";
    $("plan_cancel").hidden = !parts.length;
    if (p && p.last_error) $("plan_msg").textContent = p.last_error;
  }

  async function setPlan(body, okText) {
    $("plan_msg").textContent = "…";
    try { renderPlan(await call("api/power-plan", "POST", body)); $("plan_msg").textContent = okText; }
    catch (e) { $("plan_msg").textContent = e.message; }
  }

  function renderModeButtons() {
    const box = $("plan_mode");
    box.textContent = "";
    const modes = [["shutdown", "Herunterfahren"], ["sleep", "Ruhezustand"]];
    if (features.includes("standby")) modes.push(["standby", "Energiesparmodus"]);
    for (const [k, label] of modes) {
      const b = document.createElement("button");
      b.className = "segbtn" + (k === mode ? " on" : "");
      b.textContent = label;
      b.onclick = () => { mode = k; store.set("pcc_plan_mode", k); renderModeButtons(); };
      box.append(b);
    }
  }
  renderModeButtons();
  window.addEventListener("pcc:features", renderModeButtons);
  const timerBox = $("plan_timer");
  for (const [min, label] of [[30, "In 30 Min."], [60, "In 1 Std."], [120, "In 2 Std."], [240, "In 4 Std."]]) {
    const b = document.createElement("button");
    b.className = "segbtn";
    b.textContent = label;
    b.onclick = () => setPlan({ timer_minutes: min, mode }, "Timer gesetzt.");
    timerBox.append(b);
  }
  $("plan_afterjob").onclick = () => setPlan({ after_job: mode }, "Wird nach dem letzten KI-Job ausgeführt.");
  $("plan_cancel").onclick = async () => {
    try { renderPlan(await call("api/power-plan", "DELETE")); $("plan_msg").textContent = "Plan abgebrochen."; } catch (e) { $("plan_msg").textContent = e.message; }
  };
  // Stand kommt mit jedem Snapshot (1 Hz), so läuft der Countdown mit
  window.addEventListener("pcc:snap", ev => { if (features.includes("power_plan")) renderPlan(ev.detail.power_plan); });

  /* ---------------- Programme ---------------- */
  async function loadPrograms() {
    if (!features.includes("programs")) return;
    try {
      const d = await call("api/programs");
      const box = $("prog_list");
      box.textContent = "";
      if (!d.programs.length) { box.append(mk("p", "Keine Programme in der config.yaml des Agenten (programs:).", "empty")); return; }
      for (const p of d.programs) {
        const r = row("item prow"), info = document.createElement("div"), btn = document.createElement("button");
        info.append(mk("b", p.name), mk("small", p.running ? "Läuft" : "Aus"));
        btn.type = "button"; btn.textContent = p.running ? "Beenden" : "Starten";
        btn.onclick = async () => {
          if (p.running && !await ask({ title: p.name + " beenden?", ok: "Beenden", danger: true })) return;
          if (!p.running && window.pccGuard && !(await window.pccGuard("program", p.id, p.name, "starten"))) return;     // GPU-Konflikt-Wächter
          btn.disabled = true; $("prog_msg").textContent = "…";
          try {
            const res = await call("api/programs/" + encodeURIComponent(p.id) + "/" + (p.running ? "stop" : "start"), "POST");
            $("prog_msg").textContent = res.detail || (p.running ? "Beendet." : "Gestartet.");
          } catch (e) { $("prog_msg").textContent = e.message; }
          setTimeout(loadPrograms, 1500);
        };
        r.append(info, btn);
        box.append(r);
      }
    } catch (e) { $("prog_msg").textContent = e.message; }
  }

  /* ---------------- Prozesse ---------------- */
  let psort = store.get("pcc_psort") || "cpu";
  async function loadProcesses() {
    if (!features.includes("processes") || !$("proc_box").open) return;
    $("proc_sort").querySelectorAll(".segbtn").forEach(b => b.classList.toggle("on", b.dataset.k === psort));
    try {
      const d = await call("api/processes?sort=" + psort + "&limit=12");
      const box = $("proc_list");
      box.textContent = "";
      for (const p of d.processes) {
        const r = row("item"), info = document.createElement("div");
        info.append(mk("b", p.name), mk("small", "Prozessor " + de(p.cpu_pct, 1) + " %, Speicher " + (p.mem_mb != null ? de(p.mem_mb) : "–") + " MB" + (p.vram_mb ? ", Grafik " + de(p.vram_mb) + " MB" : "") + ", PID " + p.pid));
        r.append(info);
        if (!p.protected) {
          const kill = document.createElement("button");
          kill.type = "button"; kill.textContent = "Beenden";
          kill.onclick = async () => {
            if (!await ask({ title: p.name + " beenden?", text: "PID " + p.pid + ". Ungespeicherte Daten gehen verloren.", ok: "Beenden", danger: true })) return;
            try { await call("api/processes/" + p.pid + "/kill", "POST"); $("proc_msg").textContent = p.name + " beendet."; }
            catch (e) { $("proc_msg").textContent = e.message; }
            setTimeout(loadProcesses, 800);
          };
          r.append(kill);
        }
        box.append(r);
      }
      $("proc_vramhint").hidden = d.vram_available || psort !== "vram";
    } catch (e) { $("proc_msg").textContent = e.message; }
  }
  $("proc_sort").querySelectorAll(".segbtn").forEach(b => { b.onclick = () => { psort = b.dataset.k; store.set("pcc_psort", psort); loadProcesses(); }; });
  $("proc_box").addEventListener("toggle", loadProcesses);
  $("proc_reload").onclick = loadProcesses;

  /* ---------------- Zwischenablage ---------------- */
  $("clip_send").onclick = async () => {
    const text = $("clip_text").value;
    if (!text) return;
    $("clip_msg").textContent = "…";
    try { await call("api/action/clipboard_set", "POST", { text }); $("clip_msg").textContent = "Liegt in der Zwischenablage des PCs (Strg+V)."; }
    catch (e) { $("clip_msg").textContent = e.message; }
  };
  $("clip_get").onclick = async () => {
    $("clip_msg").textContent = "…";
    try {
      const d = await call("api/clipboard");
      $("clip_text").value = d.text || "";
      $("clip_msg").textContent = d.text ? "Inhalt vom PC geholt." : "Die Zwischenablage des PCs enthält keinen Text.";
    } catch (e) { $("clip_msg").textContent = e.message; }
  };
  window.addEventListener("pcc:features", () => { $("clip_get").hidden = !features.includes("clipboard_read"); });

  /* ---------------- Screenshot ---------------- */
  $("shot_btn").onclick = async () => {
    $("extra_msg").textContent = "Mache Screenshot …";
    try {
      const r = await fetch(pcq("api/screenshot?width=1600"), { headers: authHeaders() });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || ("Fehler " + r.status));
      openViewer({ blob: await r.blob(), title: "Screenshot", filename: "screenshot-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".jpg" });
      $("extra_msg").textContent = "";
    } catch (e) { $("extra_msg").textContent = e.message; }
  };

  /* ---------------- Jobs: Abbrechen und Verlauf ---------------- */
  $("jcancel").onclick = async () => {
    const s = states[current], j = s && s.snapshot && s.snapshot.job;
    if (!j || !await ask({ title: "Job abbrechen?", text: j.title || j.tool, ok: "Job abbrechen", no: "Weiterlaufen lassen", danger: true })) return;
    $("jcancel").disabled = true;
    try { await call("api/job/" + encodeURIComponent(j.job_id) + "/cancel", "POST"); }
    catch (e) { tell(e.message); }
    $("jcancel").disabled = false;
  };

  async function loadHistory() {
    if (!features.includes("job_history")) return;
    try {
      const d = await call("api/jobs/history?limit=12");
      const box = $("hist_list");
      box.textContent = "";
      if (!d.jobs.length) { box.append(mk("p", "Noch keine abgeschlossenen Jobs.", "empty")); return; }
      for (const j of d.jobs) {
        const r = row("item" + (j.state === "error" ? " bad" : "")), info = document.createElement("div");
        info.append(mk("b", j.title || j.tool), mk("small", j.tool + ", " + new Date(j.finished * 1000).toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" }) + ", " + mm(j.duration_s)
          + (j.state === "error" ? ". " + (j.message || "Fehlgeschlagen") : "")));
        r.append(info);
        box.append(r);
      }
    } catch (e) { /* Verlauf ist nur Zusatz */ }
  }

  // ---- Audio-Ausgabe (Phase 11.16): Standard-Wiedergabegerät wählen; das aktuelle ist markiert ----
  async function loadAudio() {
    const box = $("audio_list"), info = $("audio_msg");
    if (!features.includes("audio_output")) { box.textContent = ""; return; }
    let d;
    try { d = await call("api/audio/outputs"); } catch (e) { info.textContent = "Geräte nicht lesbar: " + e.message; return; }
    box.textContent = "";
    info.textContent = (d.outputs || []).length ? "" : "Keine aktiven Wiedergabegeräte.";
    for (const o of d.outputs || []) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = o.default ? "on" : ""; b.setAttribute("aria-pressed", o.default);
      b.textContent = o.name;
      b.title = o.default ? "aktuelle Ausgabe" : (o.communications ? "Kommunikationsgerät (Discord, Teams)" : "als Ausgabe wählen");
      b.onclick = async () => {
        if (o.default) return;
        info.textContent = "…";
        try { await call("api/action/audio_output", "POST", { device: o.id }); info.textContent = ""; toast("Ton kommt jetzt aus: " + o.name, true); }
        catch (e) { info.textContent = "Fehler: " + e.message; }
        loadAudio();
      };
      box.append(b);
    }
  }

  // Nur laden, was gerade zu sehen ist; watch() startet auch, wenn der Agent die Funktion erst später meldet
  const areas = [watch($("proc_box"), loadProcesses, 8000), watch($("audiopanel"), loadAudio, 15000),     // An- und Abstecken erscheint nach spätestens 15 s
    watch($("progpanel"), loadPrograms, 10000), watch($("histpanel"), loadHistory, 10000)];
  window.addEventListener("pcc:pc", () => areas.forEach(a => a.again()));
})();
