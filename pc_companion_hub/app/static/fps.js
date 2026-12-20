// FPS card on the dashboard (agent Phase 12.10, feature "fps"): visible while a game runs, values from the snapshot field fps.
(() => {
  const $ = id => document.getElementById(id);
  const num = (v, d) => v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const NOTE = {
    starting: "Messung startet …",
    idle: "Das Spiel zeigt gerade keine Bilder (im Hintergrund oder Ladebildschirm).",
  };
  const NO_PROCESS = "Das Spielprogramm wurde nicht gefunden (Start über einen Launcher?). Dann den Namen der exe in der config.yaml "
    + "unter gpu_lock.game_processes eintragen.";

  function level(fps) {
    if (fps == null) return "";
    return fps < 30 ? "lv-crit" : fps < 55 ? "lv-warn" : "";
  }

  function render(f) {
    const box = $("fpsbox");
    box.hidden = !f || f.state === "off";
    if (box.hidden) return;
    box.className = "panel fpsbox st-" + f.state;
    const val = $("fps_val");
    val.textContent = f.fps != null ? Math.round(f.fps) : "–";
    val.className = level(f.fps);
    $("fps_game").textContent = f.game || "";
    $("fps_ft").textContent = f.frametime_ms != null ? num(f.frametime_ms, 1) + " ms" : "–";
    $("fps_low").textContent = f.low1_fps != null ? Math.round(f.low1_fps) + " FPS" : "–";
    $("fps_cpu_box").hidden = f.tool_cpu_pct == null;
    if (f.tool_cpu_pct != null) $("fps_cpu").textContent = num(f.tool_cpu_pct, f.tool_cpu_pct < 1 ? 2 : 1) + " % CPU";
    let note = NOTE[f.state] || "";
    if (f.state === "error") note = f.error || "PresentMon meldet einen Fehler.";
    else if (f.state === "idle" && f.processes === 0) note = NO_PROCESS;
    const msg = $("fps_msg");
    msg.textContent = note;
    msg.hidden = !note;
  }

  window.addEventListener("pcc:snap", e => render(e.detail && e.detail.fps));
})();
