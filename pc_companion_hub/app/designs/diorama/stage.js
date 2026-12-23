"use strict";
// The stage above the desk: feeds the 3D room (room.js) with live values, lights page and room for the time of day, fills the monitor
// with what the PC is doing, moves the camera to a part and turns taps into "open this part". Without WebGL 2 (or when switched off)
// only the monitor remains, as a plain framed picture.
(function () {
  // Room and ruler belong to the PC: in sight on its page and while it is off, starts or nobody has logged in. "wait" is the first moment
  // after opening the page: the room stands there already, the monitor says "Verbinde …".
  PccDesign.place = (view, tab) => {
    const room = ["wait", "login", "offline", "waking"].includes(view) || (view === "live" && tab === "dash");
    $("stage").hidden = !room;
    $("ruler").hidden = !room || view === "login" || view === "wait";
    document.body.classList.toggle("in-room", room);
  };
  // Once the room has rolled out of sight, the header shows the most important values
  new IntersectionObserver(all => document.body.classList.toggle("scrolled", !all[all.length - 1].isIntersecting && !$("stage").hidden), { rootMargin: "-64px 0px 0px 0px" }).observe($("stage"));

  const stage = $("stage"), cv = $("room"), mon = $("monitor"), tag = $("tag");
  const NAME = { gpu: "Grafikkarte", cpu: "Prozessor", ram: "Arbeitsspeicher", disk: "Laufwerke", net: "Netzwerk", energy: "Strom", health: "Zustand", screen: "Bildschirm", audio: "Ton", input: "Eingabe", power: "Ein und aus", picture: "Zu den Bildern", clock: "Den Tag abspielen" };
  let room = null, on3d = store.get("pcc_3d") !== "0", failed = false, loading = false, cam = null, flight = null, part = "", big = "";
  let msg = null, snap = null, past = null, lost = false;
  let mode = PccLight.MODES.includes(store.get("pcc_light")) ? store.get("pcc_light") : "auto", modeFrom = null, modeT = 1, shown = Date.now(), light = null, cssAt = 0, cssKey = "";
  let visible = false, raf = 0, last = 0, lastDraw = 0, dirty = true, slow = 0, dpr = Math.min(2, window.devicePixelRatio || 1);

  /* ---------------- Light: page colours ---------------- */
  const rgb = c => "rgb(" + c.map(Math.round).join(",") + ")", blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), W = [255, 255, 255], B = [0, 0, 0], INK = [243, 244, 236];
  const lum = c => { const q = PccLight.rgbLin(c); return .2126 * q[0] + .7152 * q[1] + .0722 * q[2]; }, contrast = (a, b) => { const x = lum(a) + .05, y = lum(b) + .05; return Math.max(x, y) / Math.min(x, y); };
  // At dusk the wall is neither dark nor bright: shift it a little under the text until that is readable (4.6 : 1)
  const under = (wall, ink) => { const to = lum(ink) > lum(wall) ? B : W; let c = wall; for (let t = 0; t < .7 && contrast(c, ink) < 4.6; t += .03) c = blend(wall, to, t); return c; };
  function paintPage(l) {
    const key = l.css.desk.join() + l.css.wall.join() + l.css.birch.join();
    if (key === cssKey) return;
    cssKey = key;
    const r = document.documentElement.style, d = l.css.desk, dark = l.wallDark, wi = dark ? [244, 246, 244] : [16, 27, 24], wi2 = blend(wi, l.css.wall, .17), head = under(l.css.wall, wi2);
    const set = { "--desk": d, "--wall": l.css.wall, "--birch": l.css.birch, "--front": blend(d, W, .055), "--front2": blend(d, W, .11), "--well": blend(d, B, .22), "--gap": blend(d, B, .42), "--line": blend(d, W, .17), "--ink2": blend(INK, d, .18), "--ink3": blend(INK, d, .30), "--wallink": wi, "--wallink2": wi2, "--head-bg": head, "--wwell": blend(head, dark ? B : W, .24), "--wline": blend(head, dark ? W : B, .24), "--wfront": blend(head, dark ? B : W, dark ? .16 : .26) };
    for (const k in set) r.setProperty(k, rgb(set[k]));
    document.body.classList.toggle("bright", !dark);
    const t = document.querySelector('meta[name="theme-color"]'), top = rgb(head);
    if (t && t.content !== top) t.content = top;
  }
  // The shown time glides to the wanted one, so jumping back twelve hours lets the sun run through the day
  function lightNow(dt) {
    const want = past ? past.t * 1000 : Date.now(), gap = want - shown;
    if (Math.abs(gap) < 1500 || calm() || !visible) shown = want; else shown += gap * (1 - Math.exp(-dt * (past && past.playing ? 14 : 5)));
    if (modeT < 1) modeT = Math.min(1, modeT + dt / .9);
    const l = PccLight.at(new Date(shown), mode);
    light = modeT < 1 ? PccLight.between(PccLight.at(new Date(shown), modeFrom), l, PccLight.smooth(0, 1, modeT)) : l;
    return Math.abs(gap) > 1500 || modeT < 1;
  }
  function setMode(m) { if (m === mode) return; modeFrom = mode; modeT = calm() ? 1 : 0; mode = m; store.set("pcc_light", m); paintMode(); wake(); }
  function paintMode() { for (const b of $("view_light").children) { const on = b.dataset.k === mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); } }
  for (const b of $("view_light").children) b.onclick = () => setMode(b.dataset.k);
  paintMode();

  /* ---------------- What the PC is doing ---------------- */
  const hm = d => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  function dayWord(t) { const d = new Date(t * 1000), now = new Date(Date.now()); return d.toDateString() === now.toDateString() ? "heute" : "gestern"; }
  function doing() {
    if (view === "login") return { kind: "login", title: "Gesperrt", sub: "Zum Anmelden unten die PIN eingeben" };
    if (past) return { kind: "past", label: dayWord(past.t), title: past.on ? past.title || (past.busy ? "Unter Last" : "Leerlauf") : "Aus", sub: past.on ? past.sub || "" : "", big: hm(new Date(past.t * 1000)), unit: "", off: !past.on };
    if (!msg || lost) return { kind: "wait", title: lost ? "Keine Verbindung" : "Verbinde …", sub: lost ? "Der Hub antwortet nicht" : "" };
    if (msg.status === "waking") return { kind: "waking", title: "Startet …", sub: msg.waking_left > 0 ? "höchstens noch " + msg.waking_left + " s" : "", bar: 1 - (msg.waking_left || 0) / (msg.waking_total || 120) };
    if (agentDown(msg)) return { kind: "down", title: "Agent antwortet nicht", sub: "Der PC selbst ist an" };
    if (msg.status !== "online" || !snap) return { kind: "off", title: "Aus", sub: msg.last_seen ? "seit " + hm(new Date(msg.last_seen * 1000)) + (Date.now() / 1000 - msg.last_seen > 86400 ? " am " + new Date(msg.last_seen * 1000).toLocaleDateString("de-DE", { day: "numeric", month: "long" }) : "") : "", off: true };
    const g = snap.gpu || {}, c = snap.cpu || {}, game = snap.steam && snap.steam.running, f = snap.fps && snap.fps.state !== "off" ? snap.fps : null, j = snap.job, tray = [];
    const dl = snap.steam && snap.steam.downloading, plan = snap.power_plan && snap.power_plan.timer, wait = (snap.jobs || []).filter(x => x.state === "queued" && (!j || x.job_id !== j.job_id)).length;
    if (msg.scene_run && msg.scene_run.state === "running") tray.push("Szene " + msg.scene_run.name + " läuft");
    if (plan) tray.push({ shutdown: "Fährt herunter in ", sleep: "Ruhezustand in ", standby: "Schläft in " }[plan.mode] + span(plan.left_s));
    if (dl) tray.push("Lädt " + dl.name + (dl.progress != null ? " " + Math.round(dl.progress * 100) + " %" : ""));
    if (game || f) {
      if (j && (j.state === "running" || j.state === "queued")) tray.unshift(j.tool + (j.state === "running" ? " " + Math.round(j.progress * 100) + " %" : " wartet"));
      const since = game && game.since ? "seit " + span(Date.now() / 1000 - game.since) : "";
      return { kind: "game", label: "Spiel", title: game ? game.name : f.game || f.app || "Spiel", sub: since, big: f && f.fps != null ? String(Math.round(f.fps)) : "", unit: "FPS", tray, app: game && game.appid };
    }
    if (j) {
      const run = j.state === "running", sub = j.state === "error" ? j.message || "Fehlgeschlagen" : run ? [fmtEta(j.eta_s), wait ? wait + (wait === 1 ? " wartet" : " warten") : ""].filter(Boolean).join(", ") : j.state === "done" ? "Fertig" : "Wartet";
      return { kind: "job", label: j.tool, title: j.title || j.tool, sub, big: run ? String(Math.round(j.progress * 100)) : "", unit: "%", bar: run ? j.progress : j.state === "done" ? 1 : 0, tray, pic: j.has_preview };
    }
    const load = Math.max(g.util_pct || 0, c.util_pct || 0), who = (g.util_pct || 0) >= (c.util_pct || 0) ? "Grafikkarte " + Math.round(g.util_pct || 0) + " %" : "Prozessor " + Math.round(c.util_pct || 0) + " %";
    return { kind: "idle", title: load > 50 ? "Unter Last" : "Leerlauf", sub: load > 50 ? who : "Nichts zu tun", big: hm(new Date(Date.now())), unit: "", tray, clock: true };
  }

  /* ---------------- Picture on the monitor ---------------- */
  const scr = document.createElement("canvas"), sx = scr.getContext("2d", { willReadFrequently: false }), tiny = document.createElement("canvas"), tx = tiny.getContext("2d", { willReadFrequently: true });
  tiny.width = 6; tiny.height = 4;
  let picKey = "", heroImg = null, heroApp = 0, jobImg = null, jobKey = "", wallAt = 0;
  const image = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  async function loadHero(app) {
    heroApp = app; heroImg = null;
    for (const [kind, w] of [["hero", 1280], ["header", 920], ["cover", 600]]) {
      try {
        const r = await fetch(pcq("api/steam/art/" + app + "/" + kind + "?w=" + w), { headers: authHeaders() });
        if (!r.ok) continue;
        const url = URL.createObjectURL(await r.blob()), i = await image(url);
        URL.revokeObjectURL(url);
        if (heroApp === app) { heroImg = i; picKey = ""; paintMonitor(); wake(); }
        return;
      } catch (e) { /* next kind */ }
    }
  }
  async function loadJobPicture() {
    if (!previewUrl || jobKey === previewKey) return;
    const key = previewKey;
    try { const i = await image(previewUrl); if (key === previewKey) { jobImg = i; jobKey = key; picKey = ""; paintMonitor(); wake(); } } catch (e) { /* replaced meanwhile */ }
  }
  window.addEventListener("pcc:preview", loadJobPicture);

  const cover = (i, w, h, zoom) => { const k = Math.max(w / i.width, h / i.height) * (zoom || 1); sx.drawImage(i, (w - i.width * k) / 2, (h - i.height * k) / 2, i.width * k, i.height * k); };
  const lerp3 = (a, b, t) => rgb(blend(a, b, t));
  // Wallpaper of the idle PC: a valley under the same sky as outside the window
  function valley(w, h, l) {
    const day = 1 - l.night, gold = Math.max(0, 1 - Math.abs(l.elevation - 1.5) / 9), sky = blend(blend([9, 18, 34], [96, 150, 178], day), [92, 66, 104], gold * .8), low = blend(blend([24, 44, 66], [214, 222, 206], day), [240, 142, 84], gold * .9);
    const g = sx.createLinearGradient(0, 0, 0, h * .8); g.addColorStop(0, rgb(sky)); g.addColorStop(1, rgb(low));
    sx.fillStyle = g; sx.fillRect(0, 0, w, h);
    if (l.night > .5) { sx.fillStyle = "#fff"; for (let i = 0; i < 70; i++) { const a = Math.sin(i * 127.1) * 43758.5, b = Math.sin(i * 311.7) * 24634.6; sx.globalAlpha = (l.night - .5) * (.3 + .7 * (a - Math.floor(a))); sx.fillRect((a - Math.floor(a)) * w, (b - Math.floor(b)) * h * .6, 1.6, 1.6); } sx.globalAlpha = 1; }
    const f = Math.max(0, Math.min(1, l.track)), x = w * (.12 + .76 * f), y = h * (l.moon ? .28 : .62 - .42 * Math.sin(Math.PI * f)), r = h * .062;
    const halo = sx.createRadialGradient(x, y, 0, x, y, r * 5); halo.addColorStop(0, l.moon ? "rgba(220,232,255,.28)" : "rgba(255,236,190,.55)"); halo.addColorStop(1, "rgba(255,236,190,0)");
    sx.fillStyle = halo; sx.fillRect(0, 0, w, h); sx.fillStyle = l.moon ? "#dbe4f2" : lerp3([255, 246, 222], [255, 196, 120], gold); sx.beginPath(); sx.arc(x, y, r, 0, 7); sx.fill();
    for (let k = 0; k < 5; k++) {
      const base = h * (.60 + k * .085), amp = h * (.085 - k * .008); sx.beginPath(); sx.moveTo(0, h);
      for (let i = 0; i <= 80; i++) { const q = i / 80 * 6.28; sx.lineTo(w * i / 80, base - amp * (.55 * Math.sin(q * (.9 + k * .32) + k * 2.1) + .3 * Math.sin(q * (2.3 + k * .4) + k) + .15 * Math.sin(q * 5.7 + k * 3))); }
      sx.lineTo(w, h); sx.closePath(); sx.fillStyle = rgb(blend(low, blend([8, 18, 20], [38, 66, 56], day), .32 + k * .17)); sx.fill();
    }
  }
  function paintScreen(d, force) {
    const asp = room && room.set_ ? (room.set_.mesh.screen.x1 - room.set_.mesh.screen.x0) / (room.set_.mesh.screen.y1 - room.set_.mesh.screen.y0) : 1.78;
    const pic = d.kind === "game" ? (heroImg ? "h" + heroApp : "") : d.kind === "job" ? (d.pic && jobImg ? "j" + jobKey : "") : "", moving = d.kind === "past" ? Math.round(shown / 24e4) : Math.round(Date.now() / 18e4);
    const key = [d.kind, pic, asp.toFixed(2), pic || d.off ? "" : moving, mode, modeT < 1 ? Math.round(modeT * 8) : ""].join("|");
    if (key === picKey && !force) return;
    picKey = key;
    const w = scr.width = 960, h = scr.height = Math.round(960 / asp);
    if (d.kind === "off" || d.off || d.kind === "login" || d.kind === "wait" || d.kind === "down") { sx.fillStyle = d.kind === "down" ? "#0e1a1c" : "#030506"; sx.fillRect(0, 0, w, h); }
    else if (d.kind === "waking") { const g = sx.createRadialGradient(w / 2, h * .45, 0, w / 2, h * .45, w * .5); g.addColorStop(0, "#1b3a3c"); g.addColorStop(1, "#050a0b"); sx.fillStyle = g; sx.fillRect(0, 0, w, h); }
    else if (d.kind === "game" && heroImg) { sx.fillStyle = "#000"; sx.fillRect(0, 0, w, h); cover(heroImg, w, h); }
    else if (d.kind === "job" && d.pic && jobImg) {
      sx.filter = "blur(26px) brightness(.62) saturate(1.1)"; cover(jobImg, w, h, 1.15); sx.filter = "none";
    } else valley(w, h, light || PccLight.at(new Date()));
    if (!["off", "login", "wait", "down"].includes(d.kind) && !d.off) {                      // calm ground under the text
      let g = sx.createLinearGradient(0, h, 0, h * .28); g.addColorStop(0, "rgba(6,12,13,.78)"); g.addColorStop(1, "rgba(6,12,13,0)"); sx.fillStyle = g; sx.fillRect(0, 0, w, h);
      g = sx.createLinearGradient(0, 0, 0, h * .46); g.addColorStop(0, "rgba(6,12,13,.72)"); g.addColorStop(.5, "rgba(6,12,13,.56)"); g.addColorStop(1, "rgba(6,12,13,0)"); sx.fillStyle = g; sx.fillRect(0, 0, w, h);
      if (d.kind === "job") { g = sx.createLinearGradient(0, 0, w * .7, 0); g.addColorStop(0, "rgba(6,12,13,.6)"); g.addColorStop(1, "rgba(6,12,13,0)"); sx.fillStyle = g; sx.fillRect(0, 0, w, h); }
      if (d.kind === "job" && d.pic && jobImg) {                                            // the picture itself, bright and complete on the right
        const k = Math.min(h * .88 / jobImg.height, w * .46 / jobImg.width), iw = jobImg.width * k, ih = jobImg.height * k; sx.shadowColor = "rgba(0,0,0,.55)"; sx.shadowBlur = 24; sx.drawImage(jobImg, w - iw - h * .06, (h * .97 - ih) / 2, iw, ih); sx.shadowBlur = 0;
      }
    }
    let avg = [0, 0, 0];
    try { tx.drawImage(scr, 0, 0, 6, 4); const px = tx.getImageData(0, 0, 6, 4).data; for (let i = 0; i < px.length; i += 4) { const q = PccLight.rgbLin([px[i], px[i + 1], px[i + 2]]); avg = avg.map((v, k) => v + q[k] / 24); } } catch (e) { avg = [.05, .06, .06]; }
    if (room) room.setScreen(scr, avg);
  }

  /* ---------------- Text on the monitor ---------------- */
  let monText = "";
  function paintMonitor() {
    const d = doing(), key = JSON.stringify([d.kind, d.label, d.title, d.sub, d.big, d.unit, d.tray, d.off, Math.round((d.bar || 0) * 200)]);
    if (d.app && d.app !== heroApp) loadHero(d.app);
    if (key !== monText) {
      monText = key;
      mon.dataset.kind = d.kind; mon.classList.toggle("dark", !!d.off || d.kind === "wait" || d.kind === "login");
      $("m_kind").textContent = d.label || ""; $("m_title").textContent = d.title || ""; $("m_sub").textContent = d.sub || "";
      $("m_clock").textContent = d.clock || past || d.off || d.kind === "login" ? "" : hm(new Date(Date.now()));
      const b = $("m_big"); b.hidden = !d.big; b.querySelector("b").textContent = d.big || ""; b.querySelector("i").textContent = d.unit || "";
      $("m_bar").hidden = d.bar === undefined; $("m_bar").firstElementChild.style.width = Math.round((d.bar || 0) * 100) + "%";
      const t = $("m_tray"); t.textContent = ""; t.hidden = !(d.tray && d.tray.length); mon.style.setProperty("--tn", Math.min(2, (d.tray || []).length)); for (const x of (d.tray || []).slice(0, 2)) t.append(mk("span", x));
    }
    paintScreen(d);
  }

  /* ---------------- Values for the room ---------------- */
  const lab = document.createElement("canvas"), lx = lab.getContext("2d"); lab.width = 512; lab.height = 256; let labKey = "";
  function paintLabels(gpu, disks, watt) {
    const key = [gpu, disks.join(), watt].join("|");
    if (key === labKey || !room) return;
    labKey = key;
    lx.fillStyle = "#000"; lx.fillRect(0, 0, 512, 256); lx.fillStyle = "#fff"; lx.textAlign = "center"; lx.textBaseline = "middle";
    lx.font = '700 58px "Sofia Sans",sans-serif'; lx.fillText(gpu, 256, 40, 490);
    lx.font = '700 66px "Sofia Sans",sans-serif'; disks.forEach((t, i) => lx.fillText(t, 64 + i * 128, 142, 110));
    lx.fillStyle = "#eef0e2"; lx.font = '650 66px "Sofia Sans Extra Condensed","Arial Narrow",sans-serif'; lx.fillText(watt, 128, 227, 240);
    room.setLabels(lab);
  }
  const netLevel = k => Math.max(0, Math.min(1, Math.log10(Math.max(1, k || 0) / 40) / 4));
  function feed() {
    if (!room) return;
    const st = view === "login" || lost || !msg ? "offline" : msg.status;
    if (past) {
      const p = past.p || {}, on = past.on;
      room.set({ power: on ? 1 : 0, screen: on ? 1 : 0, button: on ? 1 : .6, temp: on ? p.temp : null, fan: on ? fanOf(p.temp) : 0, load: on ? Math.max(p.gpu || 0, p.cpu || 0) / 100 : 0, ram: on ? (p.ram || 0) / 100 : 0, vram: on ? (p.vram || 0) / 100 : 0, net: on ? [.25, .12] : [0, 0],
        cores: Array.from({ length: room.nCores || 16 }, (_, i) => on ? Math.max(0, Math.min(1, (p.cpu || 0) / 100 * (.4 + 1.3 * Math.abs(Math.sin(i * 2.4 + past.t / 900))))) : 0) });
      paintLabels(gpuName(), disksOf(), on && p.power != null ? Math.round(p.power) + " W" : "");
      return;
    }
    if (st === "online" && snap) {
      const g = snap.gpu || {}, c = snap.cpu || {}, r = snap.ram || {}, sn = snap.sensors || {}, watt = (g.power_w || 0) + (sn.cpu_power_w || 0);
      room.set({ power: 1, screen: 1, button: 1, temp: Math.max(g.temp_c || 0, (c.temp_c || 0) - 8) || null, fan: g.fan_pct != null ? g.fan_pct / 100 : fanOf(g.temp_c), load: Math.max(g.util_pct || 0, c.util_pct || 0) / 100, ram: r.total_mb ? r.used_mb / r.total_mb : 0, vram: g.vram_total_mb ? g.vram_used_mb / g.vram_total_mb : 0,
        disk: (snap.disks || []).slice(0, 4).map(d => d.used_pct / 100), net: [netLevel((snap.net || {}).down_kbps), netLevel((snap.net || {}).up_kbps)], cores: (c.per_core_pct || []).map(v => v / 100) });
      paintLabels(gpuName(), disksOf(), watt ? Math.round(watt) + " W" : "");
    } else {
      const down = agentDown(msg), w = st === "waking";
      room.set({ power: w ? .45 : down ? .5 : 0, screen: w ? .7 : down ? .4 : 0, button: w ? 1 : .8, temp: null, fan: w ? .3 : down ? .2 : 0, load: w ? .2 : 0, ram: 0, vram: 0, net: [0, 0], cores: Array.from({ length: room.nCores || 16 }, () => 0) });
      paintLabels(gpuName(), disksOf(), "");
    }
  }
  const fanOf = t => (t == null ? 0 : Math.max(0, Math.min(1, (t - 40) / 45)));
  let gpuText = store.get("pcc_gpu|" + current) || "", diskText = [];
  const gpuName = () => gpuText, disksOf = () => diskText;

  /* ---------------- Camera ---------------- */
  const probe = mk("div"); probe.className = "probe"; stage.append(probe);       // height of the stage while a part is open
  const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function headerPx() { const t = $("top").getBoundingClientRect(); return Math.max(48, t.height) + ($("pcbar").hidden ? 0 : $("pcbar").offsetHeight + 4); }
  function overviewCam() {
    const L = room.set_.mesh.layout, H = cv.clientHeight, inset = Math.min(.3, headerPx() / H), v = L.view, a = room.aspect, w = Math.max(v.w, v.h / (1 - inset) * a), h = w / a;
    return { c: [v.x, h / 2, PccRoomMesh.FRONT_Z], w, h, d: L.eye[2] * Math.max(1, Math.min(1.3, w / v.w)), tilt: 0, sx: L.eye[0] - v.x, sy: L.eye[1] - h / 2 };
  }
  function target() {
    if (!part) return overviewCam();
    const H = cv.clientHeight;                                          // the stage is about to shrink: aim at what stays visible of the canvas
    return room.closeup(part, [0, Math.min(.4, (headerPx() - 14) / H), 1, Math.min(1, (probe.offsetHeight || H) / H)]);
  }
  function fly(instant) {
    if (!room || !room.set_) return;
    const to = target();
    if (instant || calm() || !cam) { cam = to; flight = null; onDesk(); } else flight = { from: cam, to, t: 0, ms: part && flight === null ? 950 : 850 };
    wake();
  }

  /* ---------------- Size, start, fallback ---------------- */
  function fit() {
    if (!room || !stage.offsetParent || !cv.clientWidth) return;
    room.size(cv.clientWidth, cv.clientHeight, dpr);
    const name = cv.clientWidth / cv.clientHeight < 1.12 ? "tall" : "wide";
    if (name === big) { cam = null; fly(true); return; }
    big = name; stage.classList.toggle("tall", name === "tall");
    room.use(name).then(() => { if (big !== name) return; labKey = picKey = monText = ""; cam = null; feed(); paintMonitor(); fly(true); stage.classList.add("ready"); hint(); }).catch(giveUp);
  }
  function giveUp(e) { if (e) console.warn("Zimmer ohne 3D:", e); failed = true; flat(); }
  function flat() {
    room = null; big = ""; stage.classList.add("flat"); stage.classList.remove("ready"); mon.style.cssText = "";
    if (scr.parentNode !== mon) mon.prepend(scr);
    monText = picKey = ""; lightNow(0); paintPage(light); paintMonitor();
  }
  function start() {
    if (room || loading || !stage.offsetParent) return;
    if (!on3d || failed || !window.PccRoom || !PccRoom.supported()) { if (!stage.classList.contains("flat")) flat(); return; }
    loading = true;
    try {
      stage.classList.remove("flat"); if (scr.parentNode) scr.remove();
      room = new PccRoom(cv); fit();
      const pic = store.get("pcc_wallpic"); hang(pic || "", true);
    } catch (e) { giveUp(e); }
    loading = false;
  }
  // The browser may take the graphics context away (driver restart, too many tabs). It usually comes back; until then only the monitor remains.
  let gone = 0;
  cv.addEventListener("webglcontextlost", e => { e.preventDefault(); clearTimeout(gone); room = null; big = ""; stage.classList.remove("ready"); gone = setTimeout(() => { if (!room) flat(); }, 4000); });
  cv.addEventListener("webglcontextrestored", () => { clearTimeout(gone); failed = false; start(); });
  $("view_3d").checked = on3d;
  $("view_3d").onchange = () => { on3d = $("view_3d").checked; store.set("pcc_3d", on3d ? "1" : "0"); if (on3d) { failed = false; location.reload(); } else flat(); };
  $("view_3d_wrap").hidden = !(window.PccRoom && PccRoom.supported());

  /* ---------------- Picture on the wall ---------------- */
  // Without an own picture a quiet abstract hangs there. An own one comes from the viewer ("An die Wand hängen") and stays on this device.
  function hang(url, first) {
    $("picture_off").hidden = !url;
    if (!first) store.set("pcc_wallpic", url || "");
    if (!room) return;
    const put = i => { const c = document.createElement("canvas"), k = Math.min(1, 640 / Math.max(i.width, i.height)); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k)); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); if (room) { room.setPicture(c, c.width / c.height); wake(); } };
    if (url) { image(url).then(put).catch(() => hang("")); return; }
    const c = document.createElement("canvas"), x = c.getContext("2d"); c.width = 480; c.height = 340;
    x.fillStyle = "#e6dfcd"; x.fillRect(0, 0, 480, 340);
    for (const [px, py, r, col] of [[170, 190, 104, "#2f5a4c"], [292, 150, 78, "#d98a3a"], [318, 226, 52, "#a8432f"]]) { x.fillStyle = col; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); }
    x.fillStyle = "#1d2b2b"; x.fillRect(60, 262, 360, 7); x.globalAlpha = .9; x.fillStyle = "#e9c27c"; x.beginPath(); x.arc(170, 190, 104, Math.PI, 0); x.fill();
    room.setPicture(c, 480 / 340); wake();
  }
  $("picture_off").onclick = () => { hang(""); $("view_sheet").hidden = true; };
  // Button in the picture viewer: a small copy stays on this device, then the camera goes there
  function hangUp(blob) {
    const url = URL.createObjectURL(blob);
    image(url).then(i => {
      const k = Math.min(1, 640 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
      hang(c.toDataURL("image/jpeg", .86));
      closeViewer(); showTab("dash"); PccStage.visit("picture"); toast("Hängt jetzt im Zimmer", true);
    }).catch(() => toast("Das Bild lässt sich nicht aufhängen", false)).finally(() => URL.revokeObjectURL(url));
  }
  window.addEventListener("pcc:viewer", e => {
    const b = $("viewer_hang"), pic = e.detail && !e.detail.video && e.detail.blob;
    b.hidden = !pic || !room;
    b.onclick = pic ? () => hangUp(pic) : null;
  });

  /* ---------------- Loop ---------------- */
  const wake = () => { dirty = true; if (visible && !raf) raf = requestAnimationFrame(frame); };
  // The stage grows faster than the camera flies. Never show what is below the board at the front of the desk: there is nothing.
  function onDesk() {
    let c = cam; const seen = stage.clientHeight, H = cv.clientHeight;
    for (let i = 0; i < 4; i++) {
      room.look(c); room.last = null;
      const gap = seen - room.project([c.c[0], -2.9, PccRoomMesh.FRONT_Z])[1];
      if (gap < .5) return;
      c = { ...c, c: [c.c[0], c.c[1] + gap * c.h / H / Math.cos(c.tilt), c.c[2]] };
    }
    room.look(c);
  }
  function placeMonitor() {
    const r = room.screenRect(), out = cam && (cam.tilt > .03 || (part && part !== "screen") || (!part && (guest || (flight && flight.t < .55))));
    mon.classList.toggle("away", !!out);
    if (out) return;
    mon.style.transform = "translate(" + r.x.toFixed(2) + "px," + r.y.toFixed(2) + "px)"; mon.style.width = r.w.toFixed(2) + "px"; mon.style.height = r.h.toFixed(2) + "px";
    mon.style.fontSize = (r.h / 100).toFixed(3) + "px";
  }
  function frame(now) {
    raf = 0;
    const dt = Math.min(.1, (now - last) / 1000 || .016); last = now;
    // 30 pictures per second are enough for fans; fewer while the PC is off and when nobody has touched anything for a while
    const fast = flight || drag || (past && past.moving) || lightMoving, still = now - touched, gap = fast ? 0 : still > 300000 ? 125 : still > 60000 || (msg && msg.status !== "online" && !past) ? 62 : 31;
    if (now - lastDraw < gap && !dirty) { raf = requestAnimationFrame(frame); return; }
    const step = Math.min(.12, (now - lastDraw) / 1000 || .016); lastDraw = now; dirty = false;
    lightMoving = lightNow(step);
    if (now - cssAt > (lightMoving ? 45 : 4000)) { cssAt = now; paintPage(light); }
    if (past || modeT < 1) paintMonitor();
    if (room && room.set_) {
      if (flight) { flight.t += step * 1000 / flight.ms; const k = Math.min(1, flight.t); cam = PccRoom.between(flight.from, flight.to, ease(k)); if (k >= 1) { cam = flight.to; flight = null; } onDesk(); }
      if (room.to.power < .1 || (msg && msg.status === "waking")) room.to.button = calm() ? .8 : .62 + .38 * Math.sin(now / (msg && msg.status === "waking" ? 260 : 900));
      room.setLight(light);
      const t0 = performance.now(), moving = room.step(step); room.draw(); placeMonitor(); if (!spots.hidden) placeSpots(); measure(performance.now() - t0, step);
      if (!calm() || moving || flight || lightMoving) raf = requestAnimationFrame(frame);
    } else if (lightMoving) raf = requestAnimationFrame(frame);
  }
  let lightMoving = false, guest = false, touched = performance.now();
  for (const n of ["pointerdown", "pointermove", "keydown", "scroll"]) window.addEventListener(n, () => { touched = performance.now(); }, { passive: true });
  // Weak devices: if pictures take too long, lower the resolution step by step
  function measure(ms, step) { slow = slow * .92 + (step > .055 && flight ? 1 : ms > 24 ? 1 : 0) * .08; if (slow > .5 && dpr > .8) { dpr = Math.max(.8, dpr * .75); slow = 0; if (room) room.size(cv.clientWidth, cv.clientHeight, dpr); } }

  function awake() {
    const now = !document.hidden && inView && stage.offsetParent !== null;
    if (now === visible) return;
    visible = now;
    if (visible) { last = lastDraw = touched = performance.now(); start(); wake(); } else { cancelAnimationFrame(raf); raf = 0; }
  }
  let inView = true;
  new IntersectionObserver(all => { inView = all[all.length - 1].isIntersecting; awake(); }).observe(stage);      // several entries may arrive at once: the last one counts
  document.addEventListener("visibilitychange", awake);
  window.addEventListener("pcc:layout", () => { awake(); if (!stage.hidden && room) fit2(); });
  let fitTimer = 0; const fit2 = () => { clearTimeout(fitTimer); fitTimer = setTimeout(() => { if (cv.clientWidth && room && (room.css || []).join() !== [cv.clientWidth, cv.clientHeight].join()) fit(); }, 60); };
  new ResizeObserver(() => { if (room) { if (!room.css) fit(); else fit2(); } else start(); }).observe(cv);
  setInterval(() => { if (!visible) { lightNow(0); paintPage(light); } else if (!room) { lightNow(0); paintPage(light); paintMonitor(); } }, 20000);

  /* ---------------- Pointer: look around, tap, swipe ---------------- */
  let drag = null, hoverAt = 0;
  const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const value = id => (window.PccDash ? PccDash.brief(id) : "");
  stage.addEventListener("pointermove", e => {
    if (!room || !room.set_) return;
    const [x, y] = at(e), w = cv.clientWidth, h = stage.clientHeight;
    if (e.pointerType === "mouse") {
      if (!calm()) room.parTo = [(x / w - .5) * 2, (.5 - y / h) * 1.2];
      if (performance.now() - hoverAt < 50) return;
      hoverAt = performance.now();
      const id = e.target.closest("#monitor") ? "screen" : room.pick(x, y), ok = id && usable(id);
      stage.style.cursor = ok ? "pointer" : "";
      tag.hidden = !ok || (part && id === part); room.highlight(ok && id !== part ? id : ""); wake();
      if (ok) { tag.firstElementChild.textContent = NAME[id]; tag.lastElementChild.textContent = value(id); tag.style.transform = "translate(" + Math.min(w - 220, x + 16) + "px," + Math.max(8, y - 40) + "px)"; }
    } else if (drag) {
      drag.x = e.clientX; drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0));
      if (!calm()) room.parTo = [Math.max(-1.6, Math.min(1.6, -(e.clientX - drag.x0) / w * 3)), 0];
      wake();
    }
  });
  stage.addEventListener("pointerleave", () => { tag.hidden = true; if (room) { room.parTo = [0, 0]; room.highlight(""); } });
  stage.addEventListener("pointerdown", e => { if (e.button) return; drag = { x0: e.clientX, y0: e.clientY, x: e.clientX, t: Date.now(), moved: 0, touch: e.pointerType !== "mouse" }; });
  const drop = e => {
    const d = drag; drag = null;
    if (!d) return;
    if (room && d.touch) room.parTo = [0, 0];
    if (e.type === "pointercancel") return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (Math.hypot(dx, dy) < 9 && Date.now() - d.t < 500) { tap(e); return; }
    if (part && d.touch && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4 && window.PccDash) PccDash.next(dx < 0 ? 1 : -1);
  };
  stage.addEventListener("pointerup", drop); stage.addEventListener("pointercancel", drop);

  function usable(id) {
    if (past) return false;
    if (view === "offline") return id === "power" && role === "full" && !agentDown(msg) && !$("wake").disabled;
    if (view !== "live") return false;
    if (id === "picture") return features.includes("gallery");
    if (id === "clock") return true;
    return !!window.PccDash && PccDash.has(id);
  }
  function tap(e) {
    let id = e.target.closest("#monitor") ? "screen" : null;
    if (!id && room && room.set_) id = room.pick(...at(e));
    if (past) { if (window.PccRuler) PccRuler.live(); return; }
    if (!id || !usable(id)) { if (part && window.PccDash) PccDash.close(); return; }
    buzz(8); tag.hidden = true;
    if (room) { room.highlight(id); setTimeout(() => { if (room) room.highlight(""); }, 260); }             // touch: a short flash says "got it"
    if (id === "power" && view === "offline") { wakePc(); return; }
    if (id === "picture") { swap(() => showTab("gallery")); return; }
    if (id === "clock") { if (window.PccRuler) PccRuler.play(); return; }
    if (id === part) { PccDash.close(); return; }
    PccDash.open(id);
  }
  // Phones on HTTPS: tilting the device looks around, too
  if (window.isSecureContext && "DeviceOrientationEvent" in window && typeof DeviceOrientationEvent.requestPermission !== "function") {
    let zero = null;
    window.addEventListener("deviceorientation", e => {
      if (!room || !visible || drag || e.gamma == null || calm()) return;
      if (!zero) zero = [e.gamma, e.beta];
      zero = [zero[0] + (e.gamma - zero[0]) * .01, zero[1] + (e.beta - zero[1]) * .01];
      room.parTo = [Math.max(-1, Math.min(1, (e.gamma - zero[0]) / 16)), Math.max(-.8, Math.min(.8, (e.beta - zero[1]) / 20))];
    });
  }
  // First visit: rings on the parts that can be opened, gone for good after the first tap
  const SPOTS = ["screen", "gpu", "cpu", "audio", "disk"], spots = mk("div"); spots.id = "spots"; spots.hidden = true; stage.append(spots);
  for (const id of SPOTS) { const i = mk("i"); i.dataset.id = id; spots.append(i); }
  function hint() { spots.hidden = $("stagehint").hidden = !!store.get("pcc_hint") || view !== "live" || !!part || !!past || !(room && room.set_); }
  function placeSpots() {
    const P = room.set_.mesh.parts, box = { screen: "screen", gpu: "gpu", cpu: "cpu", audio: "headset", disk: "disks" };
    for (const i of spots.children) { const b = P[box[i.dataset.id]]; if (!b) continue; const [x, y] = room.project([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]); i.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)"; }
  }

  /* ---------------- Events ---------------- */
  window.addEventListener("pcc:state", e => {
    const fresh = !msg || msg.pc !== e.detail.pc;
    msg = e.detail; lost = false; if (msg.status !== "online") snap = null;
    if (fresh) { gpuText = store.get("pcc_gpu|" + current) || ""; heroApp = 0; heroImg = jobImg = null; jobKey = ""; }
    hint(); feed(); paintMonitor(); wake();
  });
  window.addEventListener("pcc:snap", e => {
    snap = e.detail;
    const name = ((snap.gpu || {}).name || "").replace(/^NVIDIA (GeForce )?|^AMD (Radeon )?|^Intel(\(R\))? /i, "");
    if (name && name !== gpuText) { gpuText = name; store.set("pcc_gpu|" + current, name); }
    diskText = (snap.disks || []).slice(0, 4).map(d => String(d.mount).replace(/[:\\/]+$/, "").slice(-3));
    if (!past) { feed(); paintMonitor(); }
    wake();
  });
  window.addEventListener("pcc:lost", () => { lost = true; monText = ""; feed(); paintMonitor(); wake(); });
  window.addEventListener("pcc:pc", () => { msg = snap = null; monText = ""; });
  window.addEventListener("pcc:layout", () => { monText = ""; paintMonitor(); feed(); wake(); });

  pccCommand.add([["Licht: wie draußen", "tag nacht hell dunkel auto", "sun", "auto"], ["Licht: immer Tag", "hell", "sun", "day"], ["Licht: immer Nacht", "dunkel", "sleep", "night"]].map(([t, w, i, m]) => ({ t, w, i, any: true, run: () => setMode(m) })));

  lightNow(0); paintPage(light);
  window.PccStage = {
    NAME,
    focus(id) { part = id || ""; stage.classList.toggle("close", !!part); if (part) store.set("pcc_hint", "1"); hint(); tag.hidden = true; fly(); setTimeout(() => layout(), 0); },
    travel(p) { past = p; monText = ""; hint(); feed(); paintMonitor(); wake(); },       // p: {t, on, p: history point, title, sub, moving, playing} or null = live
    hang, visit(id) { if (!room || !room.set_) return; const back = cam; setTimeout(() => { if (!room || part) return; guest = true; flight = { from: cam || back, to: room.closeup(id, [0, Math.min(.3, headerPx() / cv.clientHeight), 1, 1]), t: 0, ms: 900 }; wake(); setTimeout(() => { guest = false; if (!part) fly(); }, 2600); }, 350); },
    light: () => light, get room() { return room; }, get flat() { return stage.classList.contains("flat"); },
  };
})();
