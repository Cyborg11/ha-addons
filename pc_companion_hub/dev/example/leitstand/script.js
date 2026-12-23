"use strict";
// Leitstand, what goes beyond the layout: parts open in place of the desk, and a recorder writes load and temperature on running paper.
// Without this file the design still works, the parts are then ordinary cards below each other.
(function () {
  /* ---------------- Parts: one at a time ---------------- */
  const desk = $("lt_desk"), parts = [...document.querySelectorAll("#lt_parts > [data-part]")];

  function setPart(id) {
    PccDesign.part = id;                                                  // the back button of the phone looks here
    desk.hidden = !!id;
    document.body.classList.toggle("lt-open", !!id);                      // phones hide the instruments meanwhile, there is no room for both
    for (const p of parts) p.hidden = p.dataset.part !== id;
    document.querySelectorAll(".lt-panel [data-do], .lt-switches [data-do]").forEach(b => b.setAttribute("aria-pressed", b.dataset.do === "part:" + id));
    layout();                                                             // something appeared: blocks load their data, charts draw
  }
  for (const p of parts) {
    const back = mk("button", "Zurück zur Tafel", "lt-back"); back.type = "button"; back.prepend(icon("left"));
    back.onclick = () => closePart();                                     // the global one, it keeps the back button right
    p.prepend(back);
  }
  PccDesign.closePart = () => setPart("");
  PccDesign.openPart = id => {
    if (!parts.some(p => p.dataset.part === id)) return false;            // sound, input, power …: in another area, the hub finds the way itself
    if (tab !== "dash") showTab("dash");
    setPart(id);
    window.scrollTo(0, 0);
  };
  setPart("");

  /* ---------------- Recorder ---------------- */
  const PENS = [{ key: "gpu", ink: "--accent" }, { key: "temp", ink: "--temp" }], old = desk.querySelector("canvas"), paper = mk("canvas");
  old.replaceWith(paper);                                                 // values.js keeps drawing on the old one, nobody sees it
  paper.setAttribute("role", "img"); paper.setAttribute("aria-label", "Last und Temperatur der Grafikkarte auf laufendem Papier");
  let hours = Number(store.get("lt_speed")) || 0, past = [], timer = 0;

  function draw() {
    const w = paper.clientWidth, h = paper.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), c = paper.getContext("2d"), css = getComputedStyle(paper), ink = n => css.getPropertyValue(n).trim();
    if (paper.width !== Math.round(w * dpr) || paper.height !== Math.round(h * dpr)) { paper.width = Math.round(w * dpr); paper.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const span = hours ? hours * 3600 : PccData.LIVE_S, now = Date.now() / 1000, right = w - 16, top = 18, bottom = h - 18;
    const X = t => right - (now - t) / span * right, Y = v => bottom - Math.max(0, Math.min(100, v)) / 100 * (bottom - top);

    // printed grid and holes move with the paper
    const step = span / 12, first = Math.floor((now - span) / step) * step;
    c.strokeStyle = ink("--grid"); c.lineWidth = 1; c.beginPath();
    for (let v = 0; v <= 100; v += 10) { c.moveTo(0, Y(v)); c.lineTo(w, Y(v)); }
    for (let t = first; t < now + step; t += step) { c.moveTo(X(t), top); c.lineTo(X(t), bottom); }
    c.stroke();
    c.fillStyle = ink("--track");
    for (let t = first; t < now + step; t += step / 4) for (const y of [8, h - 8]) { c.beginPath(); c.arc(X(t), y, 2.5, 0, 7); c.fill(); }

    const points = (hours ? past.concat(PccData.live.slice(-1)) : PccData.live).filter(p => p.t > now - span - step), gap = hours ? 600 : 90;
    for (const { key, ink: color } of PENS) {
      let last = null;
      c.strokeStyle = c.fillStyle = ink(color); c.lineWidth = 1.75; c.lineJoin = "round"; c.beginPath();
      for (const p of points) {
        if (p[key] == null) continue;
        if (last && p.t - last.t < gap) c.lineTo(X(p.t), Y(p[key])); else c.moveTo(X(p.t), Y(p[key]));      // PC was off: the pen is lifted
        last = p;
      }
      if (!last) continue;
      c.lineTo(right, Y(last[key])); c.stroke();
      c.beginPath(); c.moveTo(right, Y(last[key])); c.lineTo(w, Y(last[key]) - 6); c.lineTo(w, Y(last[key]) + 6); c.fill();       // the pen
    }
  }

  // Eight pictures a second are enough for paper that moves 7 pixels in that time; none at all while nobody can see it
  function run() {
    clearTimeout(timer);
    if (document.hidden || !seen(paper)) return;
    draw();
    timer = setTimeout(run, hours ? 30000 : calm() ? 1000 : 125);
  }
  async function load() {
    if (hours) try { past = (await PccData.history(hours)).points; } catch (e) { past = []; }
    run();
  }
  watch(paper, load, 60000);                                              // when it comes into sight, then every minute
  for (const n of ["pcc:layout", "resize"]) window.addEventListener(n, run);
  document.addEventListener("visibilitychange", run);
  window.addEventListener("pcc:pc", () => { past = []; load(); });

  /* ---------------- Setting under "Ansicht" (blocks/view-options.html) and command for the search field ---------------- */
  const buttons = [...document.querySelectorAll("#lt_speed [data-k]")];
  function speed(h) {
    hours = h; store.set("lt_speed", h);
    buttons.forEach(b => { const on = Number(b.dataset.k) === h; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    load();
  }
  buttons.forEach(b => { b.onclick = () => speed(Number(b.dataset.k)); });
  speed(hours);
  pccCommand.add([{ t: "Schreiber: 6 Stunden", w: "papier verlauf langsam", i: "clock", run: () => { closePart(); showTab("dash"); speed(6); } }]);
})();
