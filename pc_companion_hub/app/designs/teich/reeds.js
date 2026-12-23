"use strict";
// The last 24 hours as reeds on the bank: one stalk per moment, as tall as the load of the graphics card, in the colour of its temperature.
// Where nothing grows the PC was off. Drag along the reeds, or use the arrow keys, and the pond shows that moment.
(function () {
  const box = $("tk_day"), cv = box.querySelector("canvas"), thread = box.querySelector("i"), out = box.querySelector("output"), now = $("tk_now"), { G } = PccPond, DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), rnd = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  let data = null, stalks = [], at = 0, lean = 0, drawn = 0, retry = 0, idle = 0;

  async function load() { const pc = current; try { const d = await PccData.history(24); if (pc !== current) return; data = d; grow(); if (at) go(at); } catch (e) { if (!data && !retry) retry = setTimeout(() => { retry = 0; if (seen(box)) load(); }, 8000); } }
  // Values around a moment, t in seconds; null for what this PC does not measure, null altogether when it was off
  function moment(t, wide) {
    const near = ((data && data.points) || []).filter(p => Math.abs(p.t - t) <= wide), s = {}; if (!near.length) return null;
    for (const k of ["gpu", "temp", "power", "cpu", "ram"]) { const v = near.map(p => p[k]).filter(x => x != null); s[k] = v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; }
    return s;
  }

  function grow() {
    const w = box.clientWidth; if (!w) return;
    const n = Math.round(w / (G.wide ? 6.5 : 5.2)), end = Date.now() / 1000, slice = DAY * 60 / n; stalks = [];
    const sum = Array.from({ length: n }, () => ({ n: 0, gpu: 0, temp: 0 })), pts = (data && data.points) || [];
    for (const p of pts) { const i = Math.floor((p.t - (end - DAY * 60)) / slice); if (i >= 0 && i < n) { sum[i].n++; sum[i].gpu += p.gpu || 0; sum[i].temp += p.temp || 0; } }
    // every moment grows a small bunch: the first stalk has the true height, the others stay below it
    sum.forEach((s, i) => { if (s.n) for (let k = 0; k < 3; k++) stalks.push({ u: (i + .5 + (k ? (rnd(i + k * 91) - .5) * 1.8 : 0)) / n, load: s.gpu / s.n / 100, part: k ? .45 + .45 * rnd(i + k * 37) : 1, temp: s.temp / s.n, r: rnd(i + k * 211), q: rnd(i + 500 + k * 77), back: k > 0 }); });
    stalks.sort((a, b) => b.back - a.back);
    paint(0);
  }
  // Green like young reeds while the card is cool, straw when it works, rust when it is hot
  const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t)), COOL = [118, 158, 92], WARM = [214, 172, 84], HOT = [205, 78, 40];
  const colour = (t, dark) => { const k = clamp((t - 42) / 40, 0, 1), c = k < .6 ? mixc(COOL, WARM, k / .6) : mixc(WARM, HOT, (k - .6) / .4); return "rgb(" + c.map(v => Math.round(v * dark)).join(",") + ")"; };

  function paint(time) {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), c = cv.getContext("2d"), night = document.documentElement.classList.contains("night"), foot = G.wide ? h - 26 : h - 42;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); c.lineCap = "round";
    const pick = at ? 1 + at / DAY : -1, tall = foot - 12, dim = night ? .62 : 1, ground = x => foot + (G.wide ? 3 * Math.sin(x * .05) : PccWater.coast(x + box.offsetLeft) * 1 + 2);
    for (const s of stalks) {
      const x = s.u * w, y = ground(x), len = 9 + (tall - 9 - (G.wide ? 0 : 14)) * Math.pow(s.load, .8) * s.part, close = pick < 0 ? 0 : Math.max(0, 1 - Math.abs(s.u - pick) * w / 26);
      const sway = (2.2 * Math.sin(time * .9 + s.u * 9 + s.r * 2) + 1.2 * Math.sin(time * 1.7 + s.r * 6) + lean * 5) * len / 60 + (s.r - .5) * 7, tx = x + sway + close * (s.u < pick ? -5 : 5), ty = y - len;
      c.strokeStyle = colour(s.temp, dim * (s.back ? .55 + .25 * s.q : .86 + .22 * s.q)); c.globalAlpha = pick < 0 ? 1 : .5 + .5 * close; c.lineWidth = 1.3 + s.q * 1.2;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + sway * .15, y - len * .55, tx, ty); c.stroke();
      if (!s.back && s.load > .5 && s.r > .35) { c.strokeStyle = night ? "#4a2f1d" : "#6b4122"; c.lineWidth = 4.2; c.beginPath(); c.moveTo(tx - sway * .10, ty + 9); c.lineTo(tx, ty + 1); c.stroke(); }      // cattail on busy hours
      if (s.q > .62 && len > 22) { c.strokeStyle = colour(s.temp, dim * .8); c.lineWidth = 1.2; const d = s.r > .5 ? 1 : -1; c.beginPath(); c.moveTo(x + sway * .2, y - len * .35); c.quadraticCurveTo(x + sway * .4 + d * 6, y - len * .62, x + sway * .5 + d * 11, y - len * .55); c.stroke(); }
    }
    c.globalAlpha = 1;
    // hours at the foot of the reeds
    const css = getComputedStyle(box); c.font = "600 11.5px " + css.fontFamily; c.fillStyle = css.color; c.textAlign = "center"; if (G.wide) { c.shadowColor = "rgba(4, 24, 16, .85)"; c.shadowBlur = 4 * dpr; }
    const end = new Date(), hour = end.getHours() + end.getMinutes() / 60; let far = w - 62;
    for (let k = Math.floor(hour / 6) * 6; k > hour - 24; k -= 6) { const x = w * (1 - (hour - k) / 24); if (x < 22 || x > far) continue; const y = G.wide ? h - 7 : ground(x) + 15; c.fillText(((k + 24) % 24) + " Uhr", x, y); far = x - 52; }
    c.textAlign = "right"; c.fillText("Jetzt", w - 8, G.wide ? h - 7 : ground(w - 20) + 15); c.shadowBlur = 0;
  }

  const num = (v, unit) => (v == null ? "–" : Math.round(v) + unit);
  function go(min) {
    clearTimeout(idle); at = clamp(Math.round(min), -DAY, 0); box.setAttribute("aria-valuenow", at); now.hidden = thread.hidden = out.hidden = !at; root.classList.toggle("tk-past", !!at);
    if (!at) { box.setAttribute("aria-valuetext", "Jetzt"); paint(0); PccPond.live(); show(null); return; }
    const t = Date.now() / 1000 + at * 60, p = moment(t, 420), none = data ? "PC aus" : "Verlauf nicht geladen", d = new Date(t * 1000), day = d.getDate() === new Date().getDate() ? "" : "gestern ", clock = day + d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    out.replaceChildren(mk("b", clock), mk("span", p ? "Grafikkarte " + num(p.gpu, NB + "%") + ", " + num(p.temp, NB + "°C") : none)); box.setAttribute("aria-valuetext", clock + ", " + (p ? "Grafikkarte " + num(p.gpu, " Prozent") + ", " + num(p.temp, " Grad") : none));
    const x = (1 + at / DAY) * box.clientWidth; thread.style.left = x + "px"; out.style.left = clamp(x, out.offsetWidth / 2 + 6, box.clientWidth - out.offsetWidth / 2 - 6) + "px";
    now.classList.toggle("left", at > -DAY * .5);
    PccPond.travel({ t, on: !!p || !data, p }); show(p); if (PccPond.still) paint(0);
    idle = setTimeout(() => { if (!hold) go(0); }, 45000);                      // nobody looks any more: back to now
  }
  const root = document.documentElement;
  // The writing on the pads: values.js fills it once a second, so the moment has its own layer on top
  const SAY = { gpu: p => [p.gpu, "%", num(p.temp, NB + "°C")], cpu: p => [p.cpu, "%", ""], ram: p => [p.ram, "%", ""], energy: p => [p.power, "", "W GPU"] };
  function show(p) {
    for (const el of document.querySelectorAll("#water .pad")) {
      let s = el.querySelector(".tk-then"); if (!at) { if (s) s.remove(); continue; }
      if (!s) { s = mk("span", null, "tk-then"); s.append(mk("span", el.firstElementChild.textContent), mk("b"), mk("small")); el.append(s); }
      const f = p && SAY[el.dataset.pad] ? SAY[el.dataset.pad](p) : [null, "", ""], unit = mk("i", f[0] == null ? "" : f[1]); s.children[1].replaceChildren(num(f[0], ""), unit); s.lastChild.textContent = f[2] || NB;
    }
  }
  const from = e => { const r = box.getBoundingClientRect(), k = clamp((e.clientX - r.left) / r.width, 0, 1); go(k > .985 ? 0 : (k - 1) * DAY); };
  // A mouse travels at once. A finger may only want to scroll: it travels after a move to the side, or when it lifts without having moved.
  let hold = false, x0 = 0, touch = null;
  const start = e => { hold = true; x0 = e.clientX; box.setPointerCapture(e.pointerId); from(e); buzz(8); };
  box.addEventListener("pointerdown", e => { if (e.button) return; if (e.pointerType === "touch") touch = { x: e.clientX, y: e.clientY, at, far: false }; else start(e); });
  box.addEventListener("pointermove", e => {
    if (touch && !hold) { const dx = Math.abs(e.clientX - touch.x), dy = Math.abs(e.clientY - touch.y); if (dx > 8 && dx > dy) start(e); else if (dy > 8) touch.far = true; }
    if (hold) { lean = clamp((e.clientX - x0) / 20, -2, 2); x0 = e.clientX; from(e); }
  });
  box.addEventListener("pointerup", e => { if (touch && !hold && !touch.far) from(e); hold = false; touch = null; });
  box.addEventListener("pointercancel", () => { if (touch && hold) go(touch.at); hold = false; touch = null; });      // the page scrolls instead
  box.addEventListener("keydown", e => { const k = { ArrowLeft: -10, ArrowDown: -10, ArrowRight: 10, ArrowUp: 10, PageDown: -60, PageUp: 60 }[e.key]; if (k) go(at + k); else if (e.key === "Home") go(-DAY); else if (e.key === "End" || (e.key === "Escape" && at)) go(0); else return; e.preventDefault(); e.stopPropagation(); });
  now.onclick = () => { go(0); box.focus({ preventScroll: true }); };

  watch($("reeds"), load, 60000);
  window.addEventListener("pcc:layout", () => requestAnimationFrame(grow)); window.addEventListener("resize", grow);
  window.addEventListener("pcc:pc", () => { data = null; stalks = []; go(0); load(); });
  window.PccReeds = { sway(t) { if (!box.clientWidth || (t - drawn < .06 && t > drawn && !hold)) return; drawn = t; lean *= .9; paint(PccPond.still ? 0 : t); }, back() { if (at) go(0); } };
  thread.hidden = true;
})();
