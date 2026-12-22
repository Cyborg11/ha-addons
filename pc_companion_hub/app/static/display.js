"use strict";
// Always-on display (PC-Companion Phase 12.8): a calm full-screen view for an old phone or tablet on a charger.
// Large values, the running job with its preview, the clock. Dimmed at night, shifted by a few pixels every minute against
// burn-in, and with the PC off a quiet page with "last seen" and the tiles that do not run on the PC.
// It reads the shared state of app.js (states, current, pcList, previewUrl, ws, lastMsgAt) once a second, so it keeps working
// through hub reconnects and PC on/off without any events of its own. User-facing text is German like the rest of the app.
(function () {
  const $ = id => document.getElementById(id);
  const root = $("display");
  if (!root) return;
  const FLAG = "pcc_display", NIGHT = "pcc_display_night";
  const STALE_MS = 15000;          // no hub message for this long: the values are old
  const CONN_GRACE_MS = 5000;      // right after start or reconnect, do not complain yet
  const BAR_MS = 10000;            // the toolbar hides again after this
  const SHIFT_MS = 60000;          // anti burn-in: move the content once a minute ...
  const SHIFT_PX = 6;              // ... by up to this many pixels in each direction
  const LOCK_RETRY_MS = 30000;     // ask again for the screen wake lock if the browser dropped it
  let active = false, timer = null, barTimer = null, lockBefore = false, ownFull = false;
  let enteredAt = 0, lastLockTry = 0, tilesKey = "";

  /* ---- night window, kept per device ---- */
  function loadNight() {
    try {
      const v = JSON.parse(store.get(NIGHT) || "null");
      if (v && typeof v === "object") return { on: v.on !== false, from: v.from || "22:00", to: v.to || "07:00" };
    } catch (e) { /* broken value: defaults */ }
    return { on: true, from: "22:00", to: "07:00" };
  }
  let night = loadNight();
  const minutes = hm => { const m = /^(\d{1,2}):(\d{2})$/.exec(hm || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  function isNight(d) {
    if (!night.on) return false;
    const a = minutes(night.from), b = minutes(night.to), t = d.getHours() * 60 + d.getMinutes();
    if (a === null || b === null || a === b) return false;
    return a < b ? t >= a && t < b : t >= a || t < b;           // a window like 22:00-07:00 runs over midnight
  }

  /* ---- rendering ---- */
  const num = v => (v === null || v === undefined ? "–" : String(Math.round(v)));
  function setVal(id, value, unit, sub, lv) {
    const el = $(id);
    el.className = "dval lv-" + lv;
    el.querySelector("b").textContent = value;
    el.querySelector("i").textContent = value === "–" ? "" : unit;
    el.querySelector("span").textContent = sub || "";
  }

  function renderLive(s) {
    const g = s.gpu || {}, c = s.cpu || {};
    const vf = g.vram_total_mb ? 100 * g.vram_used_mb / g.vram_total_mb : null;
    setVal("d_gpu", num(g.util_pct), "%", g.power_w != null ? Math.round(g.power_w) + " W" : "", "ok");
    setVal("d_temp", num(g.temp_c), "°C", g.fan_pct != null ? "Lüfter " + g.fan_pct + " %" : "", level(g.temp_c || 0, 78, 86));
    setVal("d_vram", num(vf), "%", g.vram_total_mb ? gb(g.vram_used_mb) + " / " + gb(g.vram_total_mb) + " GB" : "", level(vf || 0, 85, 95));
    setVal("d_cpu", num(c.util_pct), "%", c.temp_c != null ? Math.round(c.temp_c) + " °C" : "", level(c.util_pct || 0, 85, 95));
    const f = s.fps, game = !!(f && f.state === "measuring" && f.fps != null);
    $("d_game").hidden = !game;
    if (game) $("d_game").textContent = (f.game || f.app || "Spiel") + ", " + Math.round(f.fps) + " FPS" + (f.low1_fps != null ? ", 1 % Tief " + Math.round(f.low1_fps) : "");
    renderJob(s.job, s.jobs || []);
  }

  function renderJob(j, all) {
    const box = $("d_job");
    box.hidden = !j;
    if (!j) return;
    box.className = "djob st-" + j.state;
    $("d_jtool").textContent = j.tool;
    $("d_jstate").textContent = JOB_STATE[j.state] || j.state;
    const waiting = all.filter(x => x.state === "queued" && x.job_id !== j.job_id).length;
    $("d_jmore").textContent = waiting ? waiting + (waiting === 1 ? " wartet" : " warten") : "";
    $("d_jtitle").textContent = j.state === "error" && j.message ? j.message : (j.title || "");
    const pct = Math.round((j.progress || 0) * 100);
    $("d_jpct").textContent = pct + " %";
    $("d_jbar").style.width = pct + "%";
    $("d_jeta").textContent = j.cancel_requested && (j.state === "running" || j.state === "queued") ? "Abbruch angefordert …"
      : (j.state === "running" ? fmtEta(j.eta_s) : "");
    // app.js loads the preview of the current PC's job; reuse its object URL instead of fetching a second copy
    const pic = $("d_jpic"), ok = !!(j.has_preview && previewUrl && previewKey.startsWith(j.job_id + ":"));
    pic.hidden = !ok;
    if (ok && pic.src !== previewUrl) pic.src = previewUrl;
  }

  function renderOff(m) {
    const waking = m.status === "waking", online = m.status === "online";
    $("d_offtitle").textContent = waking ? "PC startet …" : online ? "Verbinde mit dem PC …" : agentDown(m) ? "Agent antwortet nicht" : "PC ist aus";
    $("d_offseen").textContent = waking ? (m.waking_left != null ? "noch bis zu " + m.waking_left + " s" : "")
      : online ? "" : m.last_seen ? "Zuletzt online " + ago(Date.now() / 1000 - m.last_seen) : "Noch nie online gesehen.";
    const st = m.last_stats;
    const bits = st ? [["Prozessor", st.cpu, "%"], ["Grafikkarte", st.gpu, "%"], ["", st.temp, "°C"], ["Arbeitsspeicher", st.ram, "%"]].filter(b => b[1] != null) : [];
    $("d_offstats").textContent = bits.length && !online ? "Letzte Werte: " + bits.map(b => (b[0] ? b[0] + " " : "") + b[1] + " " + b[2]).join(", ") : "";
    const away = (m.tools || []).filter(t => !t.on_pc);
    const key = JSON.stringify(away);
    if (key !== tilesKey) { tilesKey = key; fillTiles($("d_tiles"), away); }
    $("d_tiles").hidden = !away.length;
  }

  function pcId() {
    if (current && current !== ALL) return current;
    return (pcList[0] && pcList[0].id) || Object.keys(states)[0] || "";
  }

  function tick() {
    if (!active) return;
    if (current === ALL && pcList.length) selectPc(pcList[0].id);    // the display shows one PC; with "Alle" the first one
    const now = new Date(), m = states[pcId()];
    const fresh = !!ws && ws.readyState === WebSocket.OPEN && Date.now() - lastMsgAt < STALE_MS;
    $("d_time").textContent = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    $("d_date").textContent = now.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
    $("d_pc").textContent = m ? pcName(m.pc) : "PC-Companion";
    $("d_state").textContent = !fresh ? "Hub getrennt" : m ? stateText(m) : "…";
    $("d_dot").className = "dot st-" + (fresh && m ? stateClass(m) : "offline");
    $("d_conn").hidden = fresh || Date.now() - Math.max(lastMsgAt, enteredAt) < CONN_GRACE_MS;
    const live = !!(m && m.status === "online" && m.snapshot);
    $("d_live").hidden = !live;
    $("d_live").classList.toggle("stale", !fresh);
    $("d_off").hidden = live || !m;
    if (live) renderLive(m.snapshot);
    else if (m) renderOff(m);
    root.classList.toggle("night", isNight(now));
    const step = Math.floor(now.getTime() / SHIFT_MS);
    $("d_wrap").style.transform = "translate(" + Math.round(SHIFT_PX * Math.sin(step * 0.9)) + "px," + Math.round(SHIFT_PX * Math.cos(step * 1.3)) + "px)";
    if (lockWanted && !wakeLock && Date.now() - lastLockTry > LOCK_RETRY_MS) { lastLockTry = Date.now(); acquireLock(); }
    if (!$("d_bar").hidden) lockInfo();
  }

  /* ---- enter and leave ---- */
  function paint() {
    const on = active && $("login").hidden;                      // a needed login always wins
    document.body.classList.toggle("dispmode", on);
    root.hidden = !on;
  }
  new MutationObserver(paint).observe($("login"), { attributes: true, attributeFilter: ["hidden"] });

  function fullscreen(on) {
    try {
      const p = on ? document.documentElement.requestFullscreen() : document.exitFullscreen();
      if (p && p.then) p.then(() => { ownFull = on; }, () => {});
    } catch (e) { /* not supported */ }
  }

  function enter(byUser) {
    if (active) return;
    active = true; enteredAt = Date.now();
    store.set(FLAG, "1");
    lockBefore = lockWanted;
    holdScreen(true);
    if (byUser && !document.fullscreenElement && document.documentElement.requestFullscreen) fullscreen(true);   // needs the tap
    paint();
    tick();
    timer = setInterval(tick, 1000);
  }

  function exit() {
    if (!active) return;
    active = false;
    store.set(FLAG, "");
    clearInterval(timer); timer = null;
    hideBar();
    holdScreen(lockBefore);
    if (ownFull && document.fullscreenElement) fullscreen(false);
    ownFull = false;
    paint();
  }

  /* ---- toolbar: tap anywhere ---- */
  function lockInfo() {
    $("d_lockinfo").textContent = !lockAvailable()
      ? "Der Browser hält den Bildschirm nur über HTTPS an. Am Ladekabel hilft unter Android: Entwickleroptionen › „Aktiv lassen“."
      : wakeLock ? "Der Bildschirm bleibt an." : "Der Browser lässt den Bildschirm gerade nicht an (z. B. Energiesparmodus).";
  }
  function armBar() { clearTimeout(barTimer); barTimer = setTimeout(hideBar, BAR_MS); }
  function showBar() {
    $("d_night").checked = night.on; $("d_from").value = night.from; $("d_to").value = night.to;
    $("d_full").hidden = !document.documentElement.requestFullscreen;
    $("d_full").textContent = document.fullscreenElement ? "Vollbild beenden" : "Vollbild";
    lockInfo();
    $("d_bar").hidden = false;
    armBar();
  }
  function hideBar() { clearTimeout(barTimer); $("d_bar").hidden = true; }

  root.addEventListener("click", e => {
    if (e.target.closest("a")) return;                           // tiles open their page
    if (e.target.closest("#d_bar")) { armBar(); return; }
    if ($("d_bar").hidden) showBar(); else hideBar();
  });
  $("d_bar").addEventListener("focusin", () => clearTimeout(barTimer));   // no hiding while a time is being picked
  $("d_bar").addEventListener("focusout", armBar);
  function saveNight() {
    night = { on: $("d_night").checked, from: $("d_from").value || "22:00", to: $("d_to").value || "07:00" };
    store.set(NIGHT, JSON.stringify(night));
    tick();
  }
  ["d_night", "d_from", "d_to"].forEach(id => $(id).addEventListener("change", saveNight));
  $("d_full").onclick = () => { fullscreen(!document.fullscreenElement); setTimeout(showBar, 300); };
  $("d_exit").onclick = exit;
  $("dispbtn").onclick = () => { $("view_sheet").hidden = true; enter(true); };

  // #display in the address (bookmark, home screen) or a pairing link with "&display" (app.js stored the flag)
  if (location.hash === "#display") {
    history.replaceState(history.state, "", location.pathname + location.search);
    store.set(FLAG, "1");
  }
  if (store.get(FLAG) === "1") enter(false);
  window.pccDisplay = { enter: () => enter(true), exit, isNight: d => isNight(d), active: () => active };
})();
