"use strict";
// The edge of the desk is a ruler with the last 24 hours: ticks for the hours, below them how busy the PC was, nothing where it was off.
// Dragging the cursor travels to that moment: light, PC, monitor and fronts show how it was. The hole on the left plays the whole day.
// Values come from the hub history (api/history), names of games and jobs from its energy statistics.
(function () {
  const box = $("ruler"), track = $("r_track"), cv = $("r_scale"), cur = $("r_cursor"), out = $("r_time"), DAY = 86400, PLAY_MS = 15000, IDLE_MS = 45000;
  let pts = [], bucket = 60, loadedAt = 0, loadedPc = "", at = null, playing = 0, raf = 0, drag = false, idle = 0, lastHour = -1;
  const now = () => Date.now() / 1000;

  async function load() {
    if (loadedPc === current && Date.now() - loadedAt < 240000) { draw(); return; }
    const pc = current;
    if (loadedPc !== pc) pts = [];
    try {
      const r = await fetch(pcq("api/history?hours=24"), { headers: authHeaders() });
      if (r.ok) { const d = await r.json(); pts = d.points || []; bucket = d.bucket_s || 60; loadedAt = Date.now(); loadedPc = pc; }
    } catch (e) { /* the ruler stays as it is */ }
    draw();
  }

  function near(t) {
    let lo = 0, hi = pts.length - 1;
    if (hi < 0) return null;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t < t) lo = m; else hi = m; }
    const p = Math.abs(pts[lo].t - t) < Math.abs(pts[hi].t - t) ? pts[lo] : pts[hi];
    return Math.abs(p.t - t) <= Math.max(bucket * 1.6, 150) ? p : null;
  }
  // What ran at that time: a game before a job
  function event(t) {
    const e = window.PccDash && PccDash.energy; if (!e) return null;
    const hit = l => (l || []).find(x => t >= x.start - 60 && t <= x.start + x.minutes * 60 + 60);
    const g = hit(e.games), j = hit(e.jobs);
    return g ? { title: g.name, sub: "Spiel" } : j ? { title: j.name, sub: j.tool || "KI-Job" } : null;
  }

  /* ---------------- drawing ---------------- */
  function draw() {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1), c = cv.getContext("2d");
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const t1 = now(), t0 = t1 - DAY, X = t => w * (t - t0) / DAY, hour = w / 24, ink = "43,29,12";
    // how busy: a dark band that stands on the lower edge; its height is the load of the busier of CPU and graphics card
    const H = 15, base = h - 5;
    c.fillStyle = "rgba(" + ink + ",.60)";
    for (let i = 0; i < pts.length; i++) { const p = pts[i], x = X(p.t), next = pts[i + 1], e = next && next.t - p.t <= bucket * 2.5 ? X(next.t) : x + Math.max(1, w * bucket / DAY), v = Math.max(p.gpu || 0, p.cpu || 0) / 100; c.fillRect(x, base - 2 - v * H, Math.max(.6, e - x + .35), 2 + v * H); }
    // ticks hang from the upper edge
    c.strokeStyle = "rgba(" + ink + ",.85)"; c.fillStyle = "rgba(" + ink + ",.95)"; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.font = '600 15px "Sofia Sans Extra Condensed","Arial Narrow",sans-serif';
    const d = new Date(t0 * 1000); d.setMinutes(0, 0, 0);
    const part = hour > 34 ? 4 : hour > 15 ? 2 : 1, step = hour > 44 ? 1 : hour > 22 ? 2 : 3;
    for (let t = d.getTime() / 1000; t < t1 + 3600; t += 3600 / part) {
      const x = Math.round(X(t)) + .5; if (x < 0 || x > w) continue;
      const q = new Date(t * 1000), full = q.getMinutes() === 0, named = full && q.getHours() % step === 0, len = named ? 11 : full ? 8 : q.getMinutes() === 30 ? 6 : 4;
      c.lineWidth = named ? 1.5 : 1; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, len); c.stroke();
      if (named && x > 12 && x < w - 40) { const mid = q.getHours() === 0; c.fillStyle = mid ? "#8f2414" : "rgba(" + ink + ",.95)"; c.fillText(String(q.getHours()), x, 24); }
    }
    place();
  }
  function place() {
    const w = track.clientWidth, x = at == null ? w : w * (1 - (now() - at) / DAY);
    cur.style.transform = "translateX(" + Math.max(0, Math.min(w, x)).toFixed(1) + "px)";
    cur.classList.toggle("left", x < 60); cur.classList.toggle("right", x > w - 60);
    const back = $("r_now"); back.classList.toggle("flip", x > w * (back.classList.contains("flip") ? .44 : .52));      // always on the other side, the time over the slider stays free
  }

  /* ---------------- travelling ---------------- */
  const hm = t => new Date(t * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  function go(t, moving) {
    const t1 = now(); t = Math.max(t1 - DAY, Math.min(t1, t));
    if (!moving && t1 - t < 240) { live(); return; }
    at = t;
    const p = near(t), e = p && event(t), h = new Date(t * 1000).getHours();
    if (h !== lastHour) { if (drag && lastHour >= 0) buzz(6); lastHour = h; }
    out.textContent = hm(t); out.hidden = false; $("r_now").hidden = !!playing; document.body.classList.add("past");
    track.setAttribute("aria-valuenow", Math.round((t - t1) / 60)); track.setAttribute("aria-valuetext", hm(t) + (p ? ", Last " + Math.round(Math.max(p.gpu || 0, p.cpu || 0)) + " Prozent" + (e ? ", " + e.title : "") : ", PC war aus"));
    const state = { t, on: !!p, p, busy: p && Math.max(p.gpu || 0, p.cpu || 0) > 50, title: e && e.title, sub: e && e.sub, moving: !!moving, playing: !!playing };
    PccStage.travel(state); PccDash.travel(state);
    place();
    clearTimeout(idle); if (!playing) idle = setTimeout(live, IDLE_MS);
  }
  function live() {
    clearTimeout(idle); cancelAnimationFrame(raf); playing = 0; $("r_play").classList.remove("on"); $("r_play").setAttribute("aria-label", "Die letzten 24 Stunden abspielen");
    if (at == null) return;
    at = null; lastHour = -1; out.hidden = true; $("r_now").hidden = true; document.body.classList.remove("past");
    track.setAttribute("aria-valuenow", 0); track.setAttribute("aria-valuetext", "Jetzt");
    PccStage.travel(null); PccDash.travel(null); place();
  }
  function play() {
    if (playing) { live(); return; }
    if (window.PccDash && PccDash.part) PccDash.close();
    window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    playing = performance.now(); $("r_play").classList.add("on"); $("r_play").setAttribute("aria-label", "Anhalten");
    const from = now() - DAY + 60, ms = calm() ? 40000 : PLAY_MS;
    const tick = q => {
      if (!playing) return;
      const f = (q - playing) / ms;
      if (f >= 1) { live(); return; }
      go(from + f * (DAY - 60), true); raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  const timeAt = e => { const r = track.getBoundingClientRect(); return now() - DAY + DAY * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  track.addEventListener("pointerdown", e => {
    if (e.button) return;
    if (playing) live();
    if (window.PccDash && PccDash.part) PccDash.close();
    drag = true; try { track.setPointerCapture(e.pointerId); } catch (x) { /* synthetic event */ }
    box.classList.add("drag"); go(timeAt(e), true);
  });
  track.addEventListener("pointermove", e => { if (drag) go(timeAt(e), true); });
  const end = () => { if (!drag) return; drag = false; box.classList.remove("drag"); if (at != null) go(at, false); };
  track.addEventListener("pointerup", end); track.addEventListener("pointercancel", end);
  track.addEventListener("keydown", e => {
    const m = { ArrowLeft: -10, ArrowDown: -10, ArrowRight: 10, ArrowUp: 10, PageDown: -60, PageUp: 60, Home: -1440 }[e.key];
    if (e.key === "End" || e.key === "Escape") { if (at != null) { e.preventDefault(); live(); } return; }
    if (!m) return;
    e.preventDefault(); if (playing) live(); go((at == null ? now() : at) + m * 60, false);
  });
  $("r_play").onclick = play; $("r_now").onclick = live;

  watch(box, () => { if (current !== ALL) load(); else draw(); }, 60000);
  new ResizeObserver(draw).observe(cv);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  window.addEventListener("pcc:pc", () => { live(); loadedPc = ""; if (seen(box)) load(); });
  window.addEventListener("pcc:layout", () => { if (view !== "live" && view !== "offline") live(); });
  window.PccRuler = { live, play, go, get at() { return at; } };
})();
