"use strict";
// Glue between the hub and the water: where the shore runs, which pad shows what, which program is which koi, what a finger does.
// water.js paints, koi.js moves the fish, day.js knows the light, reeds.js and land.js build on window.PccPond.
//
// The page has two shapes: on a phone the land comes from below and scrolls over the pond, on a wide screen it stands on the right.
// "mode" says how much water there is: home, part (camera at one pad), area (a strip of water), ice (PC off or starting), door (login, all PCs).
(function () {
  const root = document.documentElement, cv = $("pond"), water = $("water"), tags = $("tk_tags"), boat = $("tk_boat"), hint = $("tk_hint"), iceText = $("tk_ice"), coastEl = $("coast"), reeds = $("reeds"), head = $("top"), who = $("who"), nav = $("tabs"), OVER = ".sheet:not([hidden]), #viewer:not([hidden])";
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), near = (a, b, dt, k) => a + (b - a) * (1 - Math.exp(-dt * k)), { coast } = PccWater;
  const G = { w: 1, h: 1, vh: 1, wide: false, nav: 0, top: 0, shore: 0, slip: 0, home: 0, reed: 0, box: { x: 0, y: 0, w: 1, h: 1 }, S: 300 };
  const cam = { c: [0, 0], o: [0, 0], z: 1 }, school = new PccKoi.School();
  let mode = "door", part = "", snap = null, past = null, light = null, lightTo = null, ice = 0, iceTo = 0, iced = false, rain = 0, rainTo = 0, W = null, time = 0, tilt = [0, 0], tiltTo = [0, 0], busyUntil = 0, picked = null, hover = null, issues = null;
  const still = () => calm() || store.get("tk_move") === "0";

  /* ---------------- Pads ---------------- */
  // at: place in the pond (upright, wide) in parts of the free water; r: size; fill and heat from 0 to 1
  const val = key => PccData.value(key, snap || {}), amount = (key, a, b) => { const v = val(key); return v.none ? 0 : clamp((v.at - a) / (b - a), 0, 1); };
  const PADS = [
    { id: "gpu", at: [[.28, .27], [.33, .36]], r: .190, turn: 2.2, fill: () => val("gpu.load").fill, heat: () => amount("gpu.temp", 58, 88) },
    { id: "cpu", at: [[.75, .17], [.68, .22]], r: .138, turn: .5, fill: () => val("cpu.load").fill, heat: () => amount("cpu.temp", 66, 97) },
    { id: "ram", at: [[.70, .56], [.70, .66]], r: .130, turn: 4.1, fill: () => val("ram.load").fill, heat: () => amount("ram.load", 82, 98) },
    { id: "disk", at: [[.40, .80], [.42, .86]], r: .102, turn: 5.4, fill: () => { const d = (snap && snap.disks) || [], all = d.reduce((a, x) => a + (x.total_gb || 0), 0); return all ? 1 - d.reduce((a, x) => a + (x.free_gb || 0), 0) / all : 0; }, heat: () => { const d = (snap && snap.disks) || []; return d.length ? clamp((Math.max(...d.map(x => x.used_pct || 0)) - 88) / 14, 0, 1) : 0; } },
    { id: "net", at: [[.12, .66], [.11, .22]], r: .100, turn: 1.2, plain: true, fill: () => 0, heat: () => 0 },
    { id: "energy", at: [[.92, .84], [.93, .44]], r: .098, turn: 3.2, plain: true, fill: () => 0, heat: () => 0 },
    { id: "health", at: [[.10, .95], [.14, .74]], r: .098, turn: 0 },
  ];
  PADS.forEach((p, i) => Object.assign(p, { el: water.querySelector('[data-pad="' + p.id + '"]'), i, x: 0, y: 0, dx: 0, dy: 0, vx: 0, vy: 0, R: 40, show: 0, f: 0, h: 0, press: 0, dim: 1, seed: (i * .37 + .21) % 1, mark: [.9, .84, .5] }));
  const lotus = PADS[6], leaves = PADS.slice(0, 6), pad = id => PADS.find(p => p.id === id);
  let openTo = 1, open = 1, sick = 0;

  // Finds a place for every pad that is there: wishes from above, then they push each other apart
  function arrange() {
    const B = { ...G.box }, gap = G.low ? 6 : G.wide ? 22 : 9; if (!boat.hidden) B.h -= 78;
    const S = G.S = Math.sqrt(B.w * B.h), k = G.wide ? 1 : 0, list = PADS.filter(p => !p.el.hidden);
    for (const p of list) { p.R = Math.max(G.low ? 31 : 37, S * p.r * (G.wide ? .92 : 1)); p.wish = [B.x + B.w * p.at[k][0], B.y + B.h * p.at[k][1]]; p.q = [...p.wish]; }
    for (let n = 0; n < 160; n++) for (const p of list) {
      for (const o of list) { if (o === p) continue; const dx = p.q[0] - o.q[0], dy = p.q[1] - o.q[1], d = Math.hypot(dx, dy) || 1, want = p.R + o.R + gap + (G.low && (p === lotus || o === lotus) ? 9 : 0); if (d < want) { const m = (want - d) * .5 * o.R / (p.R + o.R); p.q[0] += dx / d * m; p.q[1] += dy / d * m; } }
      p.q[0] += (p.wish[0] - p.q[0]) * .02; p.q[1] += (p.wish[1] - p.q[1]) * .02;
      p.q[0] = clamp(p.q[0], B.x + p.R, B.x + B.w - p.R); p.q[1] = clamp(p.q[1], B.y + p.R, B.y + B.h - p.R - (p === lotus ? 12 : 0));
    }
    for (const p of list) { p.x = p.q[0]; p.y = p.q[1]; p.el.style.width = p.el.style.height = 2 * p.R + "px"; p.el.style.setProperty("--r", p.R.toFixed(1) + "px"); }
    for (const k_ of school.koi) k_.goal = size(k_.info);
    let best = -1; for (let i = 1; i < 14; i++) for (let j = 1; j < 14; j++) { const x = B.x + B.w * i / 14, y = B.y + B.h * j / 14, d = Math.min(x - B.x, B.x + B.w - x, y - B.y + 20, B.y + B.h - y + 20, ...list.map(p => Math.hypot(p.x - x, p.y - y) - p.R)); if (d > best) { best = d; G.moon = [x, y, clamp(best * .72, 16, 36)]; } }
  }

  /* ---------------- Shape of the page ---------------- */
  function shoreOf(m) {
    const { w, vh, wide } = G;
    if (wide) return Math.round({ home: w - clamp(w * .31, G.low ? 330 : 372, 500), part: w - clamp(w * .43, 400, 780), area: Math.max(G.nav + clamp(w * .11, 30, 210), w - 1322), ice: w - clamp(w * .36, 340, 560), door: w - clamp(w * .42, 340, 640) }[m]);
    return Math.round({ home: clamp(vh * .655, 420, Math.max(420, vh - 190)), part: clamp(vh * .36, 236, 330), area: G.top + 30, ice: clamp(vh * .50, 300, 470), door: clamp(vh * .32, 190, 300) }[m]);
  }
  function measure(jump) {
    const before = G.shore + G.slip, was = G.wide;
    G.w = root.clientWidth; G.vh = root.clientHeight; G.h = cv.clientHeight || G.vh; G.wide = G.w >= 900 || (G.w > G.vh && G.w >= 640);
    G.low = G.wide && G.vh <= 560; root.classList.toggle("tk-wide", G.wide); root.classList.toggle("tk-low", G.low);      // low: a phone held sideways
    G.top = head.offsetHeight; G.nav = G.wide && !nav.hidden ? nav.offsetWidth + 26 : 0;
    G.shore = shoreOf(mode); G.home = shoreOf("home"); G.reed = G.low ? 54 : G.wide ? 96 : 74;
    G.slip = jump || was !== G.wide || still() || !before ? 0 : before - G.shore;
    G.box = G.wide ? { x: G.nav + 14, y: G.top + 6, w: G.home - G.nav - 56, h: G.vh - G.top - G.reed - 26 } : { x: 8, y: G.top + 2, w: G.w - 16, h: G.home - G.top - G.reed - 4 };
    root.style.setProperty("--shore", G.shore + "px"); root.style.setProperty("--reed", G.reed + "px");
    shape(); arrange(); wake();
  }
  // Outline of the land for the page, the same curve the shader knows; the lines of the rake follow it
  let shaped = "";
  function shape() {
    const long = G.wide ? G.h : G.w, key = G.wide + "|" + long; if (key === shaped) return; shaped = key;
    const line = off => { let d = ""; for (let u = -20; u <= long + 20; u += 10) { const k = 40 + coast(u) + off; d += (d ? "L" : "M") + (G.wide ? k.toFixed(1) + " " + u : u + " " + k.toFixed(1)); } return d; };
    coastEl.style.clipPath = 'path("' + line(0) + (G.wide ? "L9999 " + (long + 20) + "L9999 -20Z" : "L" + (long + 20) + " 99999L-20 99999Z") + '")';
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    for (const [off, cls] of [[0, "wet"], [9, "damp"], [22, "r1"], [31, "r2"], [40, "r3"], [49, "r4"], [58, "r5"]]) { const p = document.createElementNS(ns, "path"); p.setAttribute("d", line(off)); p.setAttribute("class", cls); svg.append(p); }
    coastEl.replaceChildren(svg);
  }

  // Grains of the gravel, one small picture that repeats
  (function grain() {
    const c = mk("canvas"), n = c.width = c.height = 200, x = c.getContext("2d"); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 3400; i++) { const r = .5 + rnd() * 1.1, dark = rnd() < .55; x.fillStyle = dark ? "rgba(10,34,30," + (.03 + rnd() * .05) + ")" : "rgba(255,255,255," + (.05 + rnd() * .10) + ")"; x.beginPath(); x.ellipse(rnd() * n, rnd() * n, r * 1.3, r, rnd() * 3, 0, 7); x.fill(); }
    root.style.setProperty("--grain", "url(" + c.toDataURL() + ")");
  })();

  function setMode() {
    const to = view === "live" ? (tab !== "dash" ? "area" : part ? "part" : "home") : view === "offline" || view === "waking" ? "ice" : "door";
    water.hidden = !(to === "home" || to === "part"); reeds.hidden = to !== "home"; iceText.hidden = view !== "offline"; nav.hidden = view !== "live";
    if (to !== "home") { pick(null); if (past) PccPond.live(); }
    const first = !root.dataset.pond; root.dataset.pond = to;
    if (to !== mode || first) { mode = to; measure(first); } else measure();
    paintHint();
  }
  PccDesign.place = setMode;

  /* ---------------- Koi: the busiest programs ---------------- */
  // {name, count, gpu, vram, cpu, ram} of every program the PC names among its busiest five of any kind
  const key = () => "tk_koi_" + current;
  let list = [], measured = false, asked = "", surveyed = -1e9;
  const weight = i => clamp(Math.max((i.gpu || 0) / 100, (i.cpu || 0) / 60), 0, 1), bulk = i => clamp(((i.ram || 0) + (i.vram || 0)) / 16384, 0, 1);
  const size = i => { const L = clamp(G.S * .30, 84, 176), len = L * (i ? .60 + .82 * Math.sqrt(bulk(i)) : .8), room = Math.min(school.area.w, school.area.h); return Math.min(len, Math.max(46, room * .95)); };
  const label = i => { const f = snap && snap.fps; return f && f.app && f.game && f.app.toLowerCase().replace(/\.exe$/, "") === i.name.toLowerCase().replace(/\.exe$/, "") ? f.game : i.name.replace(/\.exe$/i, ""); };
  function stock(fresh) {
    const want = [...list].sort((a, b) => weight(b) + bulk(b) - weight(a) - bulk(a)).slice(0, G.wide ? 10 : 7);
    if (!want.length) for (let i = 0; i < 5; i++) want.push({ name: "", id: "koi" + i });                  // nobody measured yet: koi without a name
    const ids = want.map(i => i.id || i.name);
    for (const k of school.koi) if (!ids.includes(k.id)) k.away = true;
    want.forEach((i, n) => { let k = school.get(ids[n]); if (!k) k = school.add(ids[n], size(i), weight(i), fresh); k.away = false; k.info = i; k.load = weight(i); k.goal = size(i); });
    tag();
  }
  async function survey() {
    if (!features.includes("top5") || view !== "live") return;
    const pc = current; surveyed = performance.now();
    try {
      const d = await PccData.top(), all = new Map(), of = r => { if (!all.has(r.name)) all.set(r.name, { name: r.name, count: r.count }); return all.get(r.name); };
      if (pc !== current) return;
      for (const r of d.gpu || []) { of(r).gpu = r.gpu_pct; of(r).vram = r.vram_mb; } for (const r of d.cpu || []) of(r).cpu = r.cpu; for (const r of d.ram || []) of(r).ram = r.ram_mb;
      const first = !list.length; list = [...all.values()]; measured = true; store.set(key(), JSON.stringify(list)); if (first) { pick(null); school.koi = []; } stock(first); if (picked && (picked.away || !school.koi.includes(picked))) pick(null); if (picked) card();
    } catch (e) { /* next round */ }
  }
  function recall() { measured = false; surveyed = -1e9; asked = key(); pick(null); list = []; try { const l = JSON.parse(store.get(key()) || "[]"); if (Array.isArray(l)) list = l.filter(i => i && typeof i.name === "string"); } catch (e) { /* nothing kept */ } school.koi = []; stock(true); }

  // Names swim along with the three busiest and with the one under the pointer
  const tagEls = new Map();
  function tag() {
    const top = measured && W && !past ? school.koi.filter(k => k.info && k.info.name && !k.away && k.load > .08).sort((a, b) => b.load - a.load).slice(0, G.wide ? 4 : 2) : [], show = new Set(mode === "home" ? top : []);
    for (const k of [hover, picked]) if (k && k.info && k.info.name && school.koi.includes(k)) show.add(k);
    for (const [k, el] of tagEls) if (!show.has(k)) { el.remove(); tagEls.delete(k); }
    for (const k of show) if (!tagEls.has(k)) { const el = mk("span", "", "tk-tag"); tags.append(el); tagEls.set(k, el); }
    for (const [k, el] of tagEls) { const t = label(k.info); if (el.textContent !== t) el.textContent = t; }
  }

  // The koi somebody has chosen: what it stands for, on a small card above the reeds
  const fish = mk("div", null, "tk-fish"), fishName = mk("b"), fishText = mk("span"), fishGo = mk("button", "Prozesse ansehen", "linkbtn"), fishX = mk("button", null, "icon");
  fish.hidden = true; fish.setAttribute("role", "status"); fishGo.type = fishX.type = "button"; fishX.append(icon("close")); fishX.setAttribute("aria-label", "Koi loslassen"); fish.append(fishName, fishX, fishText, fishGo); water.append(fish);
  fishX.onclick = () => { pick(null); PADS[0].el.focus({ preventScroll: true }); }; fishGo.onclick = () => reveal($("proc_box"));      // the card closes with the change of page
  document.addEventListener("keydown", e => { if (e.key === "Escape" && picked && mode === "home" && !document.querySelector(OVER)) pick(null); });
  let cardTop = 0;                                                             // upper edge of the card, the koi swims above it
  const mem = mb => (mb >= 1024 ? de(mb / 1024, 1) + NB + "GB" : de(mb) + NB + "MB");
  function card() { write(); if (picked) cardTop = fish.offsetTop - fish.offsetHeight; }
  function write() {
    const i = picked && picked.info; fish.hidden = !picked; if (!picked) return;
    if (!i || !i.name) { fishName.textContent = "Ein Koi"; fishText.textContent = features.includes("top5") ? "Der PC misst gerade noch, wer hier schwimmt." : "Dieser PC nennt keine Werte je Programm."; fishGo.hidden = true; return; }
    const now = list.includes(i) && measured, say = [i.gpu ? "Grafikkarte " + de(i.gpu) + NB + "%" : "", i.cpu ? "Prozessor " + de(i.cpu, i.cpu < 10 ? 1 : 0) + NB + "%" : "", i.ram ? "Arbeitsspeicher " + mem(i.ram) : "", i.vram ? "Grafikspeicher " + mem(i.vram) : ""].filter(Boolean);
    fishName.textContent = label(i) + (i.count > 1 ? " ×" + i.count : ""); fishText.textContent = now ? say.join(", ") || "Gerade ohne nennenswerte Last." : "Der PC misst gerade …"; fishGo.hidden = role !== "full" || !features.includes("processes");
  }
  function pick(k) { if (picked === k) return; if (picked) picked.held = false; picked = k; if (k) { k.held = true; buzz(12); told(); if (performance.now() - surveyed > 20000) survey(); } card(); tag(); wake(); }

  /* ---------------- KI job: its picture drifts across the pond ---------------- */
  const boatPic = $("tk_boatpic"), boatPct = boat.querySelector("b"), sail = { x: 0, y: 0, r: 34, to: 0, at: 0, show: 0 };
  function paintBoat() {
    const j = snap && ((snap.jobs || []).find(x => x.state === "running") || (snap.job && snap.job.state === "running" ? snap.job : null)), was = boat.hidden;
    boat.hidden = !j || G.low;                                                  // held sideways there is no room for it, the job stands on the land
    if (j) {
      const p = clamp(j.progress || 0, 0, 1), src = j.has_preview && previewKey.startsWith(j.job_id + ":") ? $("jpic").getAttribute("src") || "" : ""; if (was || p < sail.to - .2) sail.at = p; sail.to = p;
      boatPct.textContent = Math.round(100 * p) + NB + "%"; boatPic.hidden = !src; if (src && boatPic.getAttribute("src") !== src) boatPic.src = src;
    }
    if (was !== boat.hidden) arrange();
  }
  window.addEventListener("pcc:preview", () => requestAnimationFrame(paintBoat)); boatPic.onerror = () => { boatPic.hidden = true; };

  /* ---------------- Values ---------------- */
  const GOLD = [.93, .78, .38], AMBER = [1, .55, .12], RED = [.92, .20, .08], tone = p => (p.h > .88 ? RED : p.h > .58 ? AMBER : GOLD);
  function values() {
    for (const p of leaves) { const q = past && past.p; p.fTo = past ? clamp(((q && { gpu: q.gpu, cpu: q.cpu, ram: q.ram }[p.id]) || 0) / 100, 0, 1) : p.fill(); p.hTo = past ? (p.id === "gpu" && q && q.temp != null ? clamp((q.temp - 58) / 30, 0, 1) : 0) : p.heat(); if (!W) p.el.style.setProperty("--v", p.fTo.toFixed(3)); }
    const down = past ? 0 : (snap && snap.net && snap.net.down_kbps) || 0; rainTo = clamp(Math.log10(Math.max(1, down / 700)) / 3, 0, 1);
    const bad = issues ? issues.filter(i => i.level === "bad").length : 0; openTo = !issues ? .8 : !issues.length ? 1 : bad ? .12 : .42; sick = bad ? 1 : 0;
    $("tk_health").textContent = !issues ? "Zustand" : !issues.length ? "Alles gut" : issues.length + (issues.length === 1 ? " Hinweis" : " Hinweise");
  }
  const lightMode = () => { const m = store.get("tk_light"); return m === "day" || m === "night" ? m : "auto"; };
  function daylight(jump) {
    const L = PccDay.at(past ? new Date(past.t * 1000) : new Date(), lightMode()); lightTo = L; if (!light || jump) light = JSON.parse(JSON.stringify(L));
    root.classList.toggle("night", (past ? PccDay.at(new Date(), lightMode()) : L).height < -1.5);               // the land keeps the light of now
  }
  function warmTo(dt) { const k = 1 - Math.exp(-dt * 2.6); for (const n in lightTo) { const a = light[n], b = lightTo[n]; if (Array.isArray(b)) for (let i = 0; i < b.length; i++) a[i] += (b[i] - a[i]) * k; else light[n] = a + (b - a) * k; } }
  // The moon stands as it stands today: 0 new, .5 full
  const moonPhase = d => (((d / 864e5 - 10962.76) / 29.530588) % 1 + 1) % 1;

  /* ---------------- A finger in the water ---------------- */
  const spot = (x, y) => [(x - cam.o[0]) / cam.z + cam.c[0], (y - cam.o[1]) / cam.z + cam.c[1]], screen = (x, y) => [(x - cam.c[0]) * cam.z + cam.o[0], (y - cam.c[1]) * cam.z + cam.o[1]];
  let down = null, melt = null; const holes = [], food = [];
  const splash = (x, y, r, a) => { if (W && ice < .5) W.drop(x, y, r, a); };
  function nudge(x, y, power) { for (const p of PADS) { const dx = p.x + p.dx - x, dy = p.y + p.dy - y, d = Math.hypot(dx, dy) || 1, q = clamp(1 - (d - p.R) / 150, 0, 1) * power; if (d > p.R * .6) { p.vx += dx / d * q; p.vy += dy / d * q; } } }
  const canWake = () => view === "offline" && role === "full" && !$("wake").hidden && !$("wake").disabled;
  function thawed() { holes.length = 0; melt = null; iceText.classList.remove("gone"); wake(); }             // the hole is closed again
  async function wakeUp() { melt.hold = false; melt.done = true; buzz(35); PccSound.play("thaw"); await wakePc(); setTimeout(() => { if (view === "offline") refreeze(); }, 3000); }
  function refreeze() { if (melt && still()) thawed(); else if (melt) melt.done = false; }
  function feed(x, y) {
    if (!W) return;
    PccSound.play("feed"); buzz(18); told(); if (still()) return;
    for (let i = 0; i < 9 && school.food.length < 40; i++) { const a = i * 2.4, r = 6 + 9 * Math.sqrt(i) * 1.6, f = { n: "f" + time + i, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, age: 0, el: mk("i", null, "tk-food") }; school.food.push(f); food.push(f); tags.append(f.el); splash(f.x, f.y, 7, .5); }
  }
  cv.addEventListener("pointerdown", e => {
    if (e.button) return;
    const [x, y] = spot(e.clientX, e.clientY); down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, fed: false, id: e.pointerId };
    if (mode === "ice") { if (canWake()) { iceText.classList.add("gone"); melt = { x, y, r: 6, hold: true }; holes.length = 0; holes.push(melt); PccSound.play("ice"); buzz(10); if (still()) { melt.r = 60; down.timer = setTimeout(() => { if (melt) { melt.r = 150; wakeUp(); wake(); } }, 1100); } } wake(); return; }
    splash(x, y, 24, 1.5); nudge(x, y, 26); PccSound.play("plop"); wake();
    down.timer = setTimeout(() => { if (down && down.moved < 12 && mode !== "door") { down.fed = true; feed(...spot(down.x, down.y)); } }, 430);
  });
  let lastDrop = [0, 0];
  cv.addEventListener("pointermove", e => {
    const [x, y] = spot(e.clientX, e.clientY);
    if (down) down.moved = Math.max(down.moved, Math.hypot(e.clientX - down.x, e.clientY - down.y));
    if (mode === "ice") return;
    school.pointer = { x, y }; tiltTo = [(e.clientX / G.w - .5) * .16, (e.clientY / G.h - .5) * .16];
    if (Math.hypot(x - lastDrop[0], y - lastDrop[1]) > (down ? 12 : 26)) { lastDrop = [x, y]; splash(x, y, down ? 15 : 10, down ? .55 : .16); if (down) nudge(x, y, 5); }
    if (e.pointerType === "mouse") { const k = W && !past && (mode === "home" || mode === "part") ? school.hit(x, y, 10) : null; if (k !== hover) { hover = k; cv.style.cursor = k ? "pointer" : ""; tag(); } }
    wake();
  });
  const release = e => {
    const d = down; down = null; if (d) clearTimeout(d.timer);
    if (melt) { melt.hold = false; if (still() && !melt.done) thawed(); }
    if (!d || e.type !== "pointerup" || d.moved > 10 || d.fed || mode === "ice" || mode === "door") return;
    const [x, y] = spot(e.clientX, e.clientY), k = W && !past ? school.hit(x, y, e.pointerType === "mouse" ? 12 : 26) : null;
    if (k && k !== picked && mode !== "area") pick(k); else { pick(null); school.scare = { x, y, r: 150, power: .8 }; }
  };
  for (const n of ["pointerup", "pointercancel", "pointerleave"]) cv.addEventListener(n, release);
  cv.addEventListener("pointerleave", () => { school.pointer = null; if (hover) { hover = null; tag(); } });
  cv.addEventListener("contextmenu", e => e.preventDefault());
  for (const p of PADS) {
    p.el.addEventListener("pointerdown", () => { p.held = true; ringDrops(p, .5); PccSound.play("pad"); wake(); });
    p.el.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") { p.held = true; ringDrops(p, .16); wake(); } });
    for (const n of ["pointerup", "pointerleave", "pointercancel"]) p.el.addEventListener(n, () => { p.held = false; });
  }
  function ringDrops(p, a) { for (let i = 0; i < 6; i++) splash(p.x + Math.cos(i * 1.05) * p.R * .98, p.y + Math.sin(i * 1.05) * p.R * .98, 16, a); }
  window.addEventListener("deviceorientation", e => { if (e.gamma == null || G.wide) return; tiltTo = [clamp(e.gamma / 90, -.5, .5) * .5, clamp((e.beta - 40) / 90, -.5, .5) * .4]; });

  let knows = store.get("tk_seen") === "1";
  function told() { if (knows) return; knows = true; store.set("tk_seen", "1"); paintHint(); }                     // did what the hint says, or closed it
  function paintHint() {
    const show = mode === "home" && !knows; hint.hidden = !show;
    if (show) hint.querySelector("span").textContent = W ? "Tipp ein Blatt oder einen Koi an. Lange aufs Wasser drücken füttert die Kois. Zieh am Schilf, dann siehst du die letzten 24 Stunden." : "Tipp ein Blatt an, dann siehst du die Werte. Zieh am Schilf, dann siehst du die letzten 24 Stunden.";
  }
  hint.querySelector("button").onclick = () => { told(); PADS[0].el.focus({ preventScroll: true }); };

  /* ---------------- Camera ---------------- */
  function aim() {
    const scroll = G.wide ? 0 : window.scrollY, p = mode === "part" && (part === "screen" && !boat.hidden ? sail : pad(part));
    if (p && !(p.el && p.el.hidden)) {
      const left = G.wide ? G.nav : 0, right = G.wide ? G.shore : G.w, low = G.wide ? G.vh : G.shore, w = right - left, h = low - G.top, R = G.wide ? Math.min(w * .30, h * .30) : Math.min(w * .27, h * .44);
      return { c: [p.x, p.y], o: [left + w / 2 - (G.wide ? 14 : 0), G.top + h * (G.wide ? .46 : .47) - scroll * .35], z: clamp(R / (p.R || p.r), 1, 3.4) };
    }
    if (picked && mode === "home") { const B = G.box; return { c: [clamp(picked.x, B.x + B.w * .25, B.x + B.w * .75), Math.max(picked.y, B.y + B.h * .2)], o: [B.x + B.w / 2, G.top + (cardTop - G.top) / 2 - scroll * .35], z: 1.28 }; }
    return { c: [0, 0], o: [0, -scroll * (mode === "home" ? .35 : .12)], z: 1 };
  }

  /* ---------------- One picture ---------------- */
  // The moon stands where nothing covers it: between the pads, or in the middle of the smaller waters
  let moonAt = null;
  const moonTo = () => (mode === "home" || mode === "part" ? G.moon || [0, 0, 16] : G.wide ? [G.nav + (G.shore - G.nav) * .45, G.vh * .24, clamp((G.shore - G.nav) * .12, 18, 36)] : [G.w * .34, G.top + (G.shore - G.top) * (mode === "ice" ? .70 : .5), clamp((G.shore - G.top) * .16, 13, 28)]);
  // Where the water can be seen, in CSS pixels
  const sight = () => (G.wide ? [0, 0, Math.min(G.w, G.shore + G.slip + 34), G.h] : [0, 0, G.w, Math.min(G.h, G.shore + G.slip - window.scrollY + 34)]);
  function range(v) { const a = spot(G.wide ? G.nav : 0, G.wide ? 20 : G.top * .75), b = spot(v[2] - (G.wide ? 60 : 0), G.wide ? v[3] - 30 : Math.max(90, v[3] - 46)); school.area = { x: a[0], y: a[1], w: Math.max(60, b[0] - a[0]), h: Math.max(60, b[1] - a[1]) }; }
  function step(dt, snapTo) {
    const go = snapTo ? 1e6 : dt, A = aim(), v = sight();                       // go: time for everything that glides; without movement it arrives at once
    if (Math.abs(cam.z - A.z) > .003 || Math.hypot(cam.c[0] - A.c[0], cam.c[1] - A.c[1]) > (picked || part === "screen" ? 16 : .5) || Math.abs(G.slip) > .4) busyUntil = Math.max(busyUntil, performance.now() + 120);
    // while the page rolls the water follows at once, everything else glides
    for (const i of [0, 1]) { cam.c[i] = near(cam.c[i], A.c[i], go, 4.6); cam.o[i] = near(cam.o[i], A.o[i], go, 4.6); }
    cam.z = Math.exp(near(Math.log(cam.z), Math.log(A.z), go, 4.6)); G.slip = Math.abs(G.slip) < .4 ? 0 : near(G.slip, 0, go, 6.2);
    root.style.setProperty("--slip", G.slip.toFixed(1) + "px");
    warmTo(go); for (const i of [0, 1]) tilt[i] = near(tilt[i], tiltTo[i], go, 3);

    const M = moonTo(); if (!moonAt) moonAt = [...M]; for (const i of [0, 1, 2]) moonAt[i] = near(moonAt[i], M[i], go, 2.4);

    range(v);
    school.cold = past && !past.on ? 1 : ice; school.pads = mode === "home" || mode === "part" ? PADS.filter(p => !p.el.hidden).map(p => ({ x: p.x, y: p.y, r: p.R })) : []; if (dt > 0) school.step(dt, time);
    for (const f of food) { if (f.eaten) { splash(f.x, f.y, 9, .8); if (Math.random() < .5) PccSound.play("gulp"); } if (!school.food.includes(f)) { f.el.remove(); f.gone = true; } }
    for (let i = food.length - 1; i >= 0; i--) if (food[i].gone) food.splice(i, 1);
    for (const f of school.koi) if (dt > 0 && f.deep < .25 && f.speed > 34 && Math.random() < dt * 2.2) splash(f.x, f.y, 8, .10 + f.speed / 700);

    // pads drift a little and swing back after a wave
    const visible = mode === "home" || mode === "part";
    for (const p of PADS) {
      const to = visible && !p.el.hidden && time > .25 + p.i * .09 ? 1 : 0; if (to && p.show < .02 && dt > 0) ringDrops(p, .7); p.show = near(p.show, to, go, 5); if (p.show < .004) p.show = 0;
      if (dt > 0 && !snapTo) { p.vx += (-p.dx * 9 - p.vx * 2.2) * dt; p.vy += (-p.dy * 9 - p.vy * 2.2) * dt; p.dx += p.vx * dt; p.dy += p.vy * dt; }
      p.f = near(p.f, p.fTo || 0, go, 3.2); p.h = near(p.h, p.hTo || 0, go, 2); p.press = near(p.press, p.held ? 1 : 0, go, 12); p.dim = near(p.dim, picked && mode === "home" ? .26 : 1, go, 5); p.mark = tone(p);
    }
    open = near(open, openTo, go, 1.6);
    if (iced) ice = near(ice, iceTo, go, iceTo > ice ? .9 : 1.9); else ice = iceTo;
    if (melt) {                                                                 // a held finger melts a hole; full size starts the PC
      melt.r += (melt.hold ? 78 : -120) * dt; if (melt.hold) busyUntil = performance.now() + 300;
      if (melt.hold && melt.r > 92) wakeUp();
      if (melt.done) melt.r = Math.min(190, melt.r + 200 * dt); else if (melt.r < 4) { holes.length = 0; melt = null; iceText.classList.remove("gone"); }
    }
    if (ice < .02 && melt) { holes.length = 0; melt = null; iceText.classList.remove("gone"); }
    rain = near(rain, rainTo, go, 1.2);
    if (visible && dt > 0 && rain > .02) { let n = rain * rain * 26 * dt + rain * 1.6 * dt; while (n > 0) { if (Math.random() < n) { const q = spot(Math.random() * v[2], Math.random() * v[3]); splash(q[0], q[1], cam.z > 1.4 ? 14 : 6.5, (cam.z > 1.4 ? .4 : .75) + .4 * Math.random()); } n -= 1; } }
    sail.at = near(sail.at, sail.to, go, .7); sail.show = near(sail.show, boat.hidden ? 0 : 1, go, 4);
    sail.x = G.box.x + 38 + (G.box.w - 76) * sail.at; sail.y = G.box.y + G.box.h - 38 + (still() ? 0 : 3 * Math.sin(time * .9)); if (!boat.hidden && visible && dt > 0 && Math.random() < dt * 1.4) splash(sail.x - 22, sail.y + 20 * (Math.random() - .5), 13, .22);
  }
  function place2(el, x, y, s, o) { el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) translate(-50%,-50%)" + (s !== 1 ? " scale(" + s.toFixed(3) + ")" : ""); if (o !== undefined) el.style.opacity = o.toFixed(2); }
  function labels() {
    who.style.opacity = G.wide ? "" : clamp(1 - (window.scrollY - 40) / 80, 0, 1).toFixed(2);      // the leaves pass below the head while the page rolls
    if (mode !== "home" && mode !== "part") return;
    for (const p of PADS) { const [x, y] = screen(p.x + p.dx + drift(p, 0), p.y + p.dy + drift(p, 1)); if (p === lotus) p.el.style.setProperty("--inv", Math.min(1, 1.35 / cam.z).toFixed(3)); const m = p.R * cam.z * .4, out = x < (G.wide ? G.nav : 0) + m || y < m || x + m > (G.wide ? G.shore - 16 : G.w) || y + m > (G.wide ? G.vh : G.shore - 16), under = G.wide ? 1 : clamp((y - G.top * .6) / (p.R * cam.z * .6), 0, 1);
      place2(p.el, x, y, cam.z * (1 - .03 * p.press), clamp(p.show * 1.4 - .4, 0, 1) * p.dim * under); if (p.out !== out) { p.out = out; p.el.style.visibility = out ? "hidden" : ""; } }
    if (!boat.hidden) { const [x, y] = screen(sail.x, sail.y); place2(boat, x, y, cam.z, sail.show); boat.style.setProperty("--sway", (still() ? 0 : 2.4 * Math.sin(time * .7)).toFixed(2) + "deg"); }
    for (const [k, el] of tagEls) { const [x, y] = screen(k.spine[10], k.spine[11]), tw = el.offsetWidth / 2 + 4, far = k.len * .16 * cam.z + 16;
      const hits = at => (!boat.hidden && Math.hypot(sail.x - k.spine[10], sail.y + cam.o[1] - at) < 62) || PADS.some(p => { if (p.show < .5) return false; const [px, py] = screen(p.x, p.y); return Math.hypot(Math.max(0, Math.abs(px - x) - tw), Math.max(0, Math.abs(py - at) - 14)) < p.R * cam.z; }); let low = y + far, under = hits(low); if (under && !hits(y - far)) { low = y - far; under = false; } place2(el, clamp(x, el.offsetWidth / 2 + 6 + (G.wide ? G.nav : 0), sight()[2] - el.offsetWidth / 2 - 8), low, 1, low < G.top + 12 && !G.wide ? 0 : k === picked || k === hover ? 1 : under || k.away || low > G.shore - G.reed * .6 - (G.wide ? -1e4 : 0) ? 0 : .92); }
    for (const f of food) { const [x, y] = screen(f.x, f.y); place2(f.el, x, y, cam.z, clamp(14 - f.age, 0, 1)); }
  }
  const drift = (p, i) => (still() ? 0 : 2.6 * Math.sin(time * (.31 + .05 * p.i) + p.i * 2 + i * 1.7));
  function draw(steps) {
    const v = sight(); if (!W || v[2] < 2 || v[3] < 2) return;
    try { paint(steps, v); } catch (e) { console.warn(e.message); flat(); }
  }
  function paint(steps, v) {
    const s = PADS.map(p => ({ ...p, x: p.x + p.dx + drift(p, 0), y: p.y + p.dy + drift(p, 1), r: p.R, fill: p.f, heat: p.h, turn: p.turn + (still() ? 0 : .05 * Math.sin(time * .23 + p.i)) }));
    const lamp = G.wide ? [G.shore + G.slip + 6, G.vh * .24, 210, 0] : [G.w * .90, G.shore + G.slip - window.scrollY + 4, 170, 0]; lamp[3] = light.lamp * .85;
    const moon = [moonAt[0], moonAt[1] - (G.wide ? 0 : window.scrollY * .35), moonAt[2], 0]; moon[3] = clamp((-light.height - 4) / 8, 0, 1) * (1 - clamp((cam.z - 1) * 2, 0, .7));
    W.draw({ t: time, steps, cam, shore: [G.wide ? 1 : 0, G.shore + G.slip - (G.wide ? 0 : window.scrollY)], light: { ...light, lamp, lampC: [1.25, .70, .30], moon, phase: moonPhase(Date.now()) }, koi: school.koi, pads: s.slice(0, 6), lotus: { ...s[6], open, sick, r: lotus.R * .90, y: s[6].y - lotus.R * .16 }, ice, holes, tilt, clip: v });
  }

  /* ---------------- When to paint ---------------- */
  const STEPS = [1, .8, .62, .48, .36]; let raf = 0, last = 0, slow = 0, level = 0, lazy = 1, stillDue = false, owed = 0, posed = "";
  const fit = () => W && W.resize(G.w, G.h, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(2.6e6 / (G.w * G.h))) * STEPS[level]);
  function wake() { busyUntil = performance.now() + 2200; if (still()) paintStill(); else if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || document.body.classList.contains("dispmode")) { last = 0; return; }
    const v = sight(); if ((v[2] < 2 || v[3] < 2) && !G.slip) { last = 0; return; }                              // scrolled away
    const quiet = now > busyUntil, gap = document.querySelector(OVER) ? 100 : !quiet ? 0 : mode === "ice" && ice > .98 && !melt ? 160 : 1000 / (now > busyUntil + 60000 ? 24 : 30) * lazy - 6; if (last && now - last < gap) return;
    const real = last ? now - last : 33, dt = Math.min(.05, real / 1000); last = now;
    // too slow for this device: fewer pixels first, fewer pictures after that
    if (real < 400) { slow = slow * .93 + (real > Math.max(44 * lazy, gap + 25) ? .07 : 0); if (slow > .6) { slow = 0; if (level < STEPS.length - 1) { level++; fit(); } else lazy = Math.min(3, lazy + 1); } }
    owed += dt * 60; const waves = Math.min(3, Math.floor(owed + .01)); owed = clamp(owed - waves, 0, 1);           // waves run at the same speed on every screen
    time += dt; step(dt); draw(waves); labels(); if (window.PccReeds) PccReeds.sway(time);
  }
  // Without movement: one picture whenever something has changed
  function paintStill() {
    if (stillDue) return; stillDue = true;
    requestAnimationFrame(() => { stillDue = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } time = 5; if (posed !== mode || school.koi.some(k => !k.posed)) { posed = mode; range(sight()); for (let i = 0; i < 260; i++) school.step(1 / 30, i / 30); for (const k of school.koi) k.posed = true; } step(0, true); for (const p of PADS) p.show = (mode === "home" || mode === "part") && !p.el.hidden ? 1 : 0; if (light) draw(0); labels(); if (window.PccReeds) PccReeds.sway(time); if (W && W.waiting) setTimeout(wake, 80); });
  }

  /* ---------------- Sounds, off unless somebody wants them ---------------- */
  const PccSound = (function () {
    let ac = null; const on = () => store.get("tk_sound") === "1";
    function tone_(f0, f1, len, vol, type, wait) { const t = ac.currentTime + (wait || 0), o = ac.createOscillator(), g = ac.createGain(); o.type = type || "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .02); }
    const PLAY = {
      plop: () => { const f = 260 + Math.random() * 160; tone_(f, f * 2.6, .11, .09); tone_(f * 1.5, f * 3.4, .07, .04, "sine", .06); }, gulp: () => tone_(190, 420, .08, .05), pad: () => tone_(150, 95, .16, .10, "triangle"),
      feed: () => { for (let i = 0; i < 6; i++) tone_(700 + Math.random() * 700, 1500, .04, .03, "sine", i * .035); }, ice: () => { for (let i = 0; i < 4; i++) tone_(2600 - i * 380, 700, .05, .025, "square", i * .06); }, thaw: () => { [392, 523, 659, 784].forEach((f, i) => tone_(f, f, .7, .045, "sine", i * .11)); },
    };
    return { play(n) { if (!on()) return; try { ac = ac || new AudioContext(); if (ac.state === "suspended") ac.resume(); PLAY[n](); } catch (e) { /* no sound here */ } } };
  })();

  /* ---------------- Under "Ansicht" ---------------- */
  const seg = $("tk_light"), move = $("tk_move"), sound = $("tk_sound");
  function options() { seg.querySelectorAll("button").forEach(b => { const on = b.dataset.k === lightMode(); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); move.checked = !still(); move.disabled = calm(); sound.checked = store.get("tk_sound") === "1"; }
  seg.onclick = e => { const b = e.target.closest("[data-k]"); if (!b) return; store.set("tk_light", b.dataset.k); options(); daylight(); wake(); };
  move.onchange = () => { store.set("tk_move", move.checked ? "1" : "0"); options(); wake(); }; sound.onchange = () => { store.set("tk_sound", sound.checked ? "1" : "0"); PccSound.play("plop"); };

  /* ---------------- Events ---------------- */
  window.addEventListener("pcc:snap", e => { snap = e.detail; const had = pad("energy").el.hidden; queueMicrotask(() => { if (pad("energy").el.hidden !== had) arrange(); paintBoat(); values(); tag(); if (still()) wake(); }); });
  window.addEventListener("pcc:issues", e => { issues = e.detail; values(); if (still()) wake(); });
  let before = "";
  window.addEventListener("pcc:state", e => {
    const m = e.detail; if (m.status === "offline" && before === "waking") refreeze(); before = m.status; iceTo = m.status === "offline" ? 1 : m.status === "waking" ? clamp((m.waking_left ?? 60) / (m.waking_total || 120), .12, .92) : 0;
    if (!iced) { ice = iceTo; iced = true; } if (m.status !== "online") snap = null;
    const text = canWake() ? [matchMedia("(any-pointer: coarse)").matches || !G.wide ? "Halt den Finger aufs Eis" : "Halt die Maustaste auf dem Eis gedrückt", "Dann taut es, und der PC startet."] : ["", ""]; iceText.querySelector("b").textContent = text[0]; iceText.querySelector("span").textContent = text[1];
    if (still()) wake();
  });
  window.addEventListener("pcc:pc", () => { snap = null; issues = null; iced = false; iceTo = 0; past = null; recall(); values(); daylight(); });
  window.addEventListener("pcc:featureschange", () => { if (asked !== key()) recall(); area.again(); });
  window.addEventListener("resize", () => { measure(true); fit(); }); new ResizeObserver(() => { if (head.offsetHeight !== G.top || cv.clientHeight !== G.h) { measure(true); fit(); } }).observe(head);
  window.addEventListener("scroll", () => { if (G.wide) return; busyUntil = performance.now() + 300; if (still()) wake(); }, { passive: true });
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => { options(); wake(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (level || lazy > 1) { level = 0; lazy = 1; slow = 0; fit(); } daylight(); wake(); } });
  setInterval(() => { if (!past && !document.hidden) { daylight(); if (still()) wake(); } }, 30000);

  window.PccPond = {
    G, fish, wake,
    get mode() { return mode; }, get still() { return still(); },
    focus(id) { part = id; if (id) told(); setMode(); },
    // {t, on, p}: the pond shows that moment; live() comes back
    travel(q) { past = q; pick(null); tag(); values(); daylight(); wake(); }, live() { if (!past) return; past = null; tag(); values(); daylight(); if (window.PccReeds) PccReeds.back(); wake(); },
    get past() { return past; },
  };

  // No WebGL: the style sheet paints water and pads
  function flat() { W = null; root.classList.add("tk-flat"); tag(); values(); paintHint(); }
  try { W = PccWater.create(cv); } catch (e) { console.warn(e.message); }
  if (!W) root.classList.add("tk-flat");
  cv.addEventListener("webglcontextlost", () => root.classList.add("tk-flat")); cv.addEventListener("webglcontextrestored", () => { if (W) { root.classList.remove("tk-flat"); wake(); } });
  options(); daylight(true); setMode(); range(sight()); recall(); values(); fit();
  // Each survey makes the PC measure for some seconds: often only while somebody looks at one koi
  const area = watch(water, () => { if (performance.now() - surveyed > (picked ? 20000 : 85000)) survey(); }, 25000); wake();
})();
