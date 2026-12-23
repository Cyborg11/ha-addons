"use strict";
// Demo hub inside the browser: replaces fetch and WebSocket for the app's own API with invented data, so every state of the dashboard can be
// seen without a PC, an agent or Home Assistant. Not part of the add-on image (the Dockerfile copies app/ only). dev/serve_demo.py loads it
// before app.js. Address parameters: demo=game|job|idle|both|bare|off|waking|down|login|empty, role=view, pcs=2, at=21.5 (clock of the demo).
// Everything here is made up: games, pictures, programs, addresses.
(function () {
  const Q = new URLSearchParams(location.search), realFetch = window.fetch.bind(window);
  const S = { mode: Q.get("demo") || "game", role: Q.get("role") || "full", pcs: Number(Q.get("pcs")) || 1, t0: Date.now(), wakeAt: 0, waking: 0, offSince: 0 };
  const rnd = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // another time of day for the whole page
  if (Q.get("at")) {
    const at = Number(Q.get("at")), real = Date, base = new real(), want = new real(base); want.setHours(Math.floor(at), Math.round((at % 1) * 60), 12, 0);
    const shift = want - base;
    window.Date = class extends real { constructor(...a) { if (a.length) super(...a); else super(real.now() + shift); } static now() { return real.now() + shift; } };
  }
  const nowS = () => Date.now() / 1000;
  S.t0 = Date.now();

  /* ---------------- pictures ---------------- */
  const PAL = [["#0b2233", "#14506b", "#e8743b", "#f7c56b", "#fdf0cf"], ["#1c1533", "#51306b", "#c2476b", "#f28d5b", "#fbe3b9"], ["#0d2b24", "#1f6150", "#6fae7a", "#e5d07b", "#fbf5d8"], ["#23130f", "#6b2b22", "#c9552c", "#efa24a", "#fbe6bd"],
    ["#101c3a", "#2b4b8f", "#6ea3d8", "#e9d8b6", "#fdf7ea"], ["#2a0f22", "#7a1f49", "#d8465a", "#f6a06c", "#ffe9c8"], ["#0f2227", "#2d5a5e", "#8bb8a8", "#f0c987", "#fff4dc"], ["#161616", "#3d3a4a", "#8a7f98", "#dba978", "#f8ead2"]];
  function art(seed, w, h, title) {
    const r = rnd(seed * 977 + 13), p = PAL[Math.floor(r() * PAL.length)], kind = Math.floor(r() * 6), o = [], id = "g" + seed;
    o.push(`<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset=".55" stop-color="${p[1]}"/><stop offset=".85" stop-color="${p[2]}"/><stop offset="1" stop-color="${p[3]}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`);
    const m = Math.min(w, h), sx = w * (.25 + .5 * r()), sy = h * (.25 + .3 * r());
    o.push(`<circle cx="${sx}" cy="${sy}" r="${m * (.1 + .12 * r())}" fill="${p[4]}" opacity=".92"/>`);
    if (kind === 0 || kind === 5) for (let l = 0; l < 4; l++) { let d = `M0 ${h}`; for (let i = 0; i <= 12; i++) d += ` L${w * i / 12} ${h * (.52 + l * .13) - m * (.12 - l * .02) * Math.abs(Math.sin(i * (1.1 + l * .37) + seed + l)) - m * .03 * r()}`; o.push(`<path d="${d} L${w} ${h}Z" fill="${[p[1], p[0], p[0], "#05090c"][l]}" opacity="${.62 + l * .12}"/>`); }
    if (kind === 1) for (let l = 0; l < 9; l++) { let d = `M0 ${h * (.55 + l * .055)}`; for (let i = 1; i <= 10; i++) d += ` Q${w * (i - .5) / 10} ${h * (.55 + l * .055) + (i % 2 ? -1 : 1) * m * .03} ${w * i / 10} ${h * (.55 + l * .055)}`; o.push(`<path d="${d} L${w} ${h} L0 ${h}Z" fill="${l % 2 ? p[1] : p[0]}" opacity=".7"/>`); }
    if (kind === 2) for (let i = 0; i < 26; i++) { const bw = w * (.03 + .06 * r()), x = r() * w, bh = h * (.14 + .42 * r()); o.push(`<rect x="${x}" y="${h - bh}" width="${bw}" height="${bh}" fill="${r() < .5 ? p[0] : "#0a0d12"}" opacity=".9"/>`); for (let k = 0; k < 7; k++) if (r() < .5) o.push(`<rect x="${x + bw * (.2 + .5 * r())}" y="${h - bh * r()}" width="${m * .012}" height="${m * .018}" fill="${p[3]}"/>`); }
    if (kind === 3) for (let i = 0; i < 30; i++) { const x = r() * w, b = h * (.78 + .2 * r()), th = m * (.16 + .3 * r()); o.push(`<path d="M${x} ${b - th} L${x + th * .22} ${b} L${x - th * .22} ${b}Z" fill="${r() < .5 ? p[0] : "#07130f"}" opacity=".88"/>`); }
    if (kind === 4) for (let i = 0; i < 7; i++) o.push(`<circle cx="${w * (.5 + .1 * Math.sin(i + seed))}" cy="${h * .62}" r="${m * (.44 - i * .055)}" fill="none" stroke="${p[2 + i % 3]}" stroke-width="${m * .018}" opacity=".8"/>`);
    if (kind === 5) o.push(`<path d="M${w * .3} ${h * .7} l${m * .05} -${m * .3} l${m * .05} ${m * .3}Z" fill="${p[4]}"/>`);
    if (title) { const words = title.split(" "), lines = []; for (const x of words) { if (lines.length && (lines[lines.length - 1] + " " + x).length < 12) lines[lines.length - 1] += " " + x; else lines.push(x); } const fs = Math.min(w / 6.2, w * 1.5 / Math.max(...lines.map(l => l.length))); lines.forEach((l, i) => o.push(`<text x="${w * .08}" y="${h * (h > w ? .8 : .92) - (lines.length - 1 - i) * fs * 1.02}" font-family="Impact,Haettenschweiler,Arial Narrow Bold,sans-serif" font-size="${fs}" fill="${p[4]}">${l.replace(/&/g, "&amp;")}</text>`)); }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${o.join("")}</svg>`;
  }
  const svg = s => new Response(new Blob([s], { type: "image/svg+xml" }), { status: 200, headers: { "Content-Type": "image/svg+xml" } });

  /* ---------------- library ---------------- */
  const NAMES = ["Nordlicht Express", "Kosmos Kurier", "Burgfried", "Tiefsee 9", "Rallye Harz", "Pilzwald", "Letzte Laterne", "Gleis 17", "Wolkenkutscher", "Dampf & Donner", "Mondbasis Mo", "Kartoffelkönig", "Eisbrecher", "Turmfalke", "Sternenbäcker",
    "Kellerkinder", "Mauerspecht", "Salzstraße", "Der Uhrmacher", "Moorhexe", "Hafenkran 3", "Zeppelinjahre", "Bernsteinküste", "Fuchsbau"];
  const GAMES = NAMES.map((name, i) => { const r = rnd(i * 31 + 5); return { appid: 1000 + i, name, state: i === 4 ? "update_required" : i === 9 ? "downloading" : "installed", launchable: i !== 9, size_gb: Math.round((2 + r() * 96) * 10) / 10,
    non_steam: i === 14, last_played: i === 20 ? null : nowS() - (i * i * .4 + i * .6 + .2) * 86400 * (i ? 1 : .2), playtime_min: Math.round(r() * r() * 9000), progress: i === 9 ? .64 : null, has_custom: { cover: false, header: false, hero: false, logo: false }, art_ver: 1 }; });
  const JOBTITLES = ["Leuchtturm im Sturm, Ölgemälde", "Fuchs im verschneiten Wald", "Altbauküche am Morgen", "Zeppelin über dem Hafen", "Porträt einer Uhrmacherin", "Bergdorf im Nebel", "Gewächshaus bei Nacht"];
  const RATIOS = [[832, 1216], [1024, 1024], [1216, 832], [1344, 768], [896, 1152]];
  const PICS = Array.from({ length: 64 }, (_, i) => ({ name: "2026-12/" + String(20481 - i * 7).padStart(5, "0") + ".png", mtime: nowS() - i * i * 420 - 300, size: 1.2e6 + (i * 7919 % 900) * 1000, ratio: RATIOS[(i * 7 + (i >> 2)) % 5], seed: 100 + i, video: i === 6 ? false : undefined }));

  /* ---------------- a day in the life of the PC ---------------- */
  const wob = (t, s) => .5 + .5 * Math.sin(t / s) * Math.sin(t / (s * 2.7) + 1.3);
  function dayPlan(ts) {                                                            // what the PC did at this time of day
    const d = new Date(ts * 1000), h = d.getHours() + d.getMinutes() / 60, back = (nowS() - ts) / 3600;
    if (back < .75 && S.mode !== "off" && S.mode !== "down") return S.mode;
    const on = (h >= 7.2 && h < 8.3) || h >= 12.4 || h < .9;
    if (!on) return "off";
    if (h >= 19.1 && h < 21.7) return "game";
    if ((h >= 13.4 && h < 14.5) || (h >= 16.2 && h < 17.3) || h >= 22.1) return "job";
    return "idle";
  }
  const LOADS = { idle: [4, 38, 34, 18, 9, 58], job: [97, 71, 318, 84, 16, 71], game: [91, 66, 272, 58, 38, 64], both: [99, 74, 338, 91, 41, 78] };
  function values(kind, ts) {
    const L = LOADS[kind] || LOADS.idle, k = kind === "idle" ? 1 : .12;
    const f = (i, s, amp) => L[i] * (1 + (wob(ts, s) - .5) * amp * k) + (kind === "idle" ? wob(ts, s * .7) * [7, 3, 22, 4, 9, 3][i] : 0);
    return { gpu: Math.min(100, f(0, 41, 2)), temp: f(1, 300, .5), power: f(2, 60, 1.6), vram: Math.min(99, f(3, 900, .5)), cpu: Math.min(100, f(4, 37, 5)), ram: f(5, 1200, .3) };
  }
  function history(hours) {
    const bucket = Math.max(30, Math.floor(hours * 3600 / 700)), t1 = nowS(), pts = [];
    if (S.mode === "empty") return { points: [], bucket_s: 30, hours };
    for (let t = t1 - hours * 3600; t <= t1; t += bucket) {
      const kind = dayPlan(t); if (kind === "off" || kind === "down") continue;
      const v = values(kind, t); for (const q in v) v[q] = Math.round(v[q] * 10) / 10;
      pts.push({ t: Math.floor(t / bucket) * bucket, ...v });
    }
    return { points: pts, bucket_s: bucket, hours };
  }

  /* ---------------- live state ---------------- */
  const cores = Array.from({ length: 20 }, () => 10);
  const GAME = GAMES[0], job = { tool: "Bildstudio", job_id: "demo-1", state: "running", progress: .38, title: JOBTITLES[0], message: null, has_preview: true, preview_ver: 1, updated: 0, cancel_requested: false, position: null };
  let plan = { timer: null, after_job: null, last_error: null }, sceneRun = null, gameSince = nowS() - 4360, muted = false, volume = 34, audioCur = "a1";
  const status = () => S.mode === "off" || S.mode === "down" ? "offline" : S.mode === "waking" ? "waking" : "online";
  function snapshot() {
    const t = nowS(), v = values(S.mode, t), busy = S.mode !== "idle" && S.mode !== "empty", jobs = [];
    const base = v.cpu;
    for (let i = 0; i < cores.length; i++) cores[i] = Math.max(0, Math.min(100, base * (.35 + 1.5 * wob(t * 3 + i * 47, 5 + i % 4)) + (i % 7 === 0 ? 12 : 0)));
    if (S.mode === "job" || S.mode === "both") {
      job.progress += .006; if (job.progress >= 1) { job.progress = .02; job.preview_ver++; job.title = JOBTITLES[job.preview_ver % JOBTITLES.length]; job.job_id = "demo-" + job.preview_ver; }
      job.eta_s = Math.round((1 - job.progress) * 165);
      jobs.push({ ...job, state: job.cancel_requested ? "error" : "running", message: job.cancel_requested ? "Abgebrochen" : null }, { ...job, job_id: "demo-q1", state: "queued", progress: 0, title: JOBTITLES[3], has_preview: false, position: 1 }, { ...job, job_id: "demo-q2", tool: "3D-Werkstatt", state: "queued", progress: 0, title: "Holzkiste mit Beschlägen", has_preview: false, position: 2 });
    }
    const game = S.mode === "game" || S.mode === "both";
    const snap = { host: "WERKBANK", uptime_s: 3600 * 9.4 + (Date.now() - S.t0) / 1000, ts: t, cpu: { util_pct: Math.round(base * 10) / 10, per_core_pct: cores.map(c => Math.round(c * 10) / 10), temp_c: Math.round(41 + base * .5), freq_mhz: 3900 + Math.round(base * 14) },
      ram: { used_mb: Math.round(65536 * v.ram / 100), total_mb: 65536 }, net: { up_kbps: Math.round(120 + 900 * wob(t, 6)), down_kbps: Math.round(busy ? 2200 + 24000 * wob(t, 9) : 300 + 900 * wob(t, 9)) },
      disks: [{ mount: "C:", used_pct: 61, total_gb: 1862, free_gb: 726 }, { mount: "D:", used_pct: 78, total_gb: 3726, free_gb: 820 }, { mount: "E:", used_pct: 94, total_gb: 931, free_gb: 56 }],
      gpu: { name: "NVIDIA GeForce RTX 5080", temp_c: Math.round(v.temp), util_pct: Math.round(v.gpu), vram_used_mb: Math.round(16303 * v.vram / 100), vram_total_mb: 16303, power_w: Math.round(v.power), power_limit_w: 360, clock_mhz: Math.round(700 + v.gpu * 20), fan_pct: Math.round(Math.max(0, (v.temp - 36) * 1.7)) },
      sensors: { cpu_power_w: Math.round(28 + base * 1.4), gpu_mem_temp_c: Math.round(v.temp + 6), gpu_fan_rpm: Math.round(Math.max(0, (v.temp - 36) * 62)), ram_temp_c: 43, drives: [{ name: "NVMe 2 TB", temp_c: 47 }, { name: "SATA 4 TB", temp_c: 35 }] },
      gpu_lock: { holder: game ? { owner: "Spiel: " + GAME.name, since: gameSince, by_agent: true } : jobs.length ? { owner: "Bildstudio", since: t - 90, by_agent: false } : null, game_priority: true },
      steam: { running: game ? { appid: GAME.appid, name: GAME.name, since: gameSince } : null, downloading: { appid: 1009, name: NAMES[9], progress: .64 } },
      fps: game ? { state: "measuring", game: GAME.name, app: "game.exe", fps: 138 + 9 * wob(t, 3), frametime_ms: 7.1, low1_fps: 96 + 6 * wob(t, 8), error: null, tool_cpu_pct: .3, processes: 1 } : { state: "off" },
      power_plan: plan.timer ? { ...plan, timer: { ...plan.timer, left_s: Math.max(0, Math.round(plan.timer.end - t)) } } : plan, job: jobs[0] || null, jobs };
    // bare: no sensors, no values of the graphics card, no drives: what the agent sends while a driver restarts
    return S.mode === "bare" ? { ...snap, gpu: {}, sensors: {}, disks: [], cpu: { util_pct: snap.cpu.util_pct, per_core_pct: [], temp_c: null, freq_mhz: null } } : snap;
  }
  const TOOLS = [["Bildstudio", "KI", "ai", true], ["Videowerkstatt", "KI", "video", true], ["Sprachmodell", "KI", "bot", true], ["Home Assistant", "Zuhause", "home", false], ["Getränkeliste", "Zuhause", "drink", false], ["NAS", "Zuhause", "server", false], ["Musik", "", "music", false], ["Statistik", "", "chart", true]];
  const FEATURES = ["power_plan", "processes", "top5", "job_cancel", "job_history", "standby", "agent_status", "gallery", "screenshot", "clipboard", "clipboard_read", "monitor_off", "health", "claude_code", "display", "audio_output", "remote_input", "guard", "gpu_lock", "steam", "steam_update", "steam_uninstall", "steam_griddb", "sig_send", "programs", "browse", "fps"];
  function message(pc) {
    const st = pc && pc !== "pc1" ? "offline" : status(), on = st === "online";
    const tiles = TOOLS.map(([name, group, icon, on_pc], i) => ({ name, group, icon, on_pc, url: "http://" + (on_pc ? "werkbank" : "zuhause") + ".example:" + (7800 + i), state: on_pc && !on ? (st === "waking" ? "waking" : "pc_off") : i === 2 ? "down" : "up" }));
    return { pc: pc || "pc1", name: pc === "pc2" ? "Wohnzimmer" : "Werkbank", status: st, offline_reason: S.mode === "down" ? "agent_down" : null, api_ok: true, api_version: 1, api_expected: 1, host: "WERKBANK", waking_left: S.mode === "waking" ? Math.max(0, Math.round((S.wakeAt - Date.now()) / 1000)) : null, waking_total: S.waking || 90,
      wake_mode: "standby", pending_launch: S.pending || null, pending_update: null, launch_result: null, scene_run: sceneRun, practice_run: null, last_seen: on ? nowS() : S.offSince || nowS() - 7.4 * 3600, last_stats: { cpu: 7, ram: 41, gpu: 3, temp: 38, uptime_s: 30000 }, wol_configured: true, snapshot: on ? snapshot() : null, tools: S.mode === "empty" ? [] : tiles, features: on || S.mode === "waking" || st === "offline" ? FEATURES : [] };
  }

  /* ---------------- socket ---------------- */
  const socks = new Set();
  class FakeSocket {
    constructor() { this.readyState = 0; socks.add(this); setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen({}); this.push({ pcs: pcs(), role: S.role, default: "pc1" }); this.tick(); }, 60); this.timer = setInterval(() => this.tick(), 1000); }
    push(m) { if (this.readyState === 1 && this.onmessage) this.onmessage({ data: JSON.stringify(m) }); }
    tick() { if (S.mode === "waking" && Date.now() > S.wakeAt) { S.mode = S.next || "idle"; if (S.pending) S.pending = null; gameSince = nowS(); } for (const p of pcs()) this.push(message(p.id)); }
    close() { this.readyState = 3; clearInterval(this.timer); socks.delete(this); if (this.onclose) this.onclose({}); }
  }
  FakeSocket.CONNECTING = 0; FakeSocket.OPEN = 1; FakeSocket.CLOSED = 3;
  const pcs = () => [{ id: "pc1", name: "Werkbank" }, { id: "pc2", name: "Wohnzimmer" }].slice(0, S.pcs);
  window.WebSocket = FakeSocket;
  if (S.mode === "waking") { S.waking = 90; S.wakeAt = Date.now() + 40000; }
  if (S.mode === "off") S.offSince = nowS() - 7.4 * 3600;

  /* ---------------- API ---------------- */
  const json = (d, status) => new Response(JSON.stringify(d), { status: status || 200, headers: { "Content-Type": "application/json" } });
  const fail = (status, detail) => json({ detail }, status);
  const later = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));
  let scenes = [{ id: "s1", name: "Zocken", icon: "", wake: true, steps: [{ type: "program_stop", id: "studio", name: "Bildstudio" }, { type: "action", name: "audio_output", device: "Kopfhörer" }, { type: "game_launch", appid: 1000, name: NAMES[0] }] }, { id: "s2", name: "Filmabend", icon: "", wake: true, steps: [{ type: "action", name: "display", mode: "external" }, { type: "ha_scene", entity_id: "scene.film" }] },
    { id: "s3", name: "Gute Nacht", icon: "", wake: false, steps: [{ type: "action", name: "mute" }, { type: "power_plan", after_job: "standby" }] }];
  let schedules = [{ id: "z1", name: "Morgens wecken", days: [0, 1, 2, 3, 4], time: "07:10", action: { type: "wake" }, enabled: true, text: "Mo bis Fr um 07:10: PC aufwecken", next: iso(1), skip_date: null }, { id: "z2", name: "Nachts aus", days: [0, 1, 2, 3, 4, 5, 6], time: "00:45", action: { type: "standby_if_idle", idle_minutes: 10, window_minutes: 120, mode: "standby" }, enabled: true, text: "Täglich ab 00:45: Energiesparmodus, wenn 10 Min. nichts läuft", next: iso(1), skip_date: null }];
  function iso(d) { return new Date(Date.now() + d * 864e5).toISOString().slice(0, 10); }
  const programs = [{ id: "studio", name: "Bildstudio", running: true }, { id: "comfy", name: "Knoteneditor", running: false }, { id: "llm", name: "Sprachmodell", running: false }];
  let inbox = { available: true, max: 20, text_max: 2000, count_max: 8, studio: "http://werkbank.example:7860", wait: null, items: [], sent: [{ id: "p1", state: "done", count: 2, images: 2, at: nowS() - 5200 }] };
  const devices = [{ id: "d1", name: "Handy", role: "full", last_seen: nowS() - 20 }, { id: "d2", name: "Laptop", role: "full", last_seen: nowS() - 7200 }, { id: "d3", name: "Altes Handy am Regal", role: "view", last_seen: nowS() - 60 }];
  const energyDays = Array.from({ length: 14 }, (_, i) => { const r = rnd(i + 3)(); return { day: iso(i - 13), kwh: i === 13 ? 1.84 : .6 + r * 2.9, eur: null }; }).map(d => ({ ...d, eur: d.kwh * .32 }));
  const cost = k => ({ kwh: k, eur: k * .32 });
  const topOf = () => ({ gpu: [["game.exe", 1, 88, 7400], ["Bildstudio", 2, 41, 6100], ["dwm.exe", 1, 4, 820], ["Browser", 14, 3, 640], ["Chat", 5, 1, 210]].map(a => ({ name: a[0], count: a[1], gpu_pct: a[2] * (.9 + .2 * Math.random()), vram_mb: a[3] })), cpu: [["game.exe", 1, 27.4], ["Browser", 14, 4.8], ["Bildstudio", 2, 3.9], ["System", 1, 1.2], ["Chat", 5, .8]].map(a => ({ name: a[0], count: a[1], cpu: a[2] * (.8 + .4 * Math.random()) })),
    ram: [["game.exe", 1, 11800], ["Bildstudio", 2, 9400], ["Browser", 14, 5200], ["Chat", 5, 980], ["Explorer", 1, 310]].map(a => ({ name: a[0], count: a[1], ram_mb: a[2] })), disk: [["Steam", 3, 38e6, 1e6, 37e6], ["game.exe", 1, 12e6, 11e6, 1e6], ["System", 1, 2e6, 1e6, 1e6]].map(a => ({ name: a[0], count: a[1], io_bps: a[2], read_bps: a[3], write_bps: a[4] })),
    net: { total_bps: 2.9e6, per_program_bps: false, items: [{ name: "Steam", count: 3, conns: 14 }, { name: "Browser", count: 14, conns: 11 }, { name: "game.exe", count: 1, conns: 4 }] }, gpu_available: true, sampled_at: nowS() });
  const claude = { busy: 1, waiting: 1, subagents_running: 2, sessions: [{ name: "Dashboard neu gestalten", project: "ha-addons", branch: "feature/room", entrypoint: "claude-desktop", status: "busy", alive: true, updated_s: 3, tool: { name: "Edit", summary: "room.js", running: true }, text: "Ich gleiche jetzt die Lichtfarben von Zimmer und Seite an.", plan: [{ status: "completed", content: "Zimmer modellieren" }, { status: "completed", content: "Licht berechnen" }, { status: "in_progress", content: "Oberfläche bauen" }, { status: "pending", content: "Testen und veröffentlichen" }], subagents: [{ type: "Explore", description: "Alte Stile finden", finished: false, tool: { name: "Grep", summary: "style.css" } }, { type: "general-purpose", description: "Kontraste prüfen", finished: false }] },
    { name: "Spielstand-Backup", project: "werkzeuge", branch: "main", entrypoint: "cli", status: "waiting", waiting_for: "approve Bash", alive: true, updated_s: 240, tool: null, text: "Darf ich den Zeitplan anlegen?", plan: [], subagents: [] }, { name: "Fotobuch sortieren", project: "bilder", branch: null, entrypoint: "cli", status: "idle", alive: true, updated_s: 5400, tool: null, text: "", plan: [], subagents: [] }] };
  const selftest = () => ({ checked: nowS(), items: [["Agent", "ok", "Erreichbar, Version passt."], ["Hub", "ok", "Aktuell."], ["MQTT", "ok", "Verbunden."], ["LibreHardwareMonitor", "ok", "Liefert Werte."], ["Grafikkarte", "ok", "RTX 5080, Werte kommen an."], ["FPS-Messung", "off", "PresentMon ist nicht eingerichtet."], ["Wake-on-LAN", "warn", "Die Broadcast-Adresse passt nicht zum Netz der Karte. Im Add-on 192.0.2.255 eintragen."], ["Benachrichtigungen", "ok", "Eingerichtet."]].map(([label, state, text], i) => ({ id: "t" + i, label, state, text })) });
  const practice = { done: 1, total: 4, run: null, tests: [{ id: "a", title: "Energiesparmodus, dann aufwecken", how: "Der Hub schickt den PC schlafen und weckt ihn wieder.", why: "", available: true, link: null, button: { kind: "standby_wake", label: "Energiesparmodus, dann aufwecken", pin: true }, blocked: "", mark: { state: "ok", at: nowS() - 9e5, by: "Handy", note: "" }, run: null }, { id: "b", title: "Spiel vom Handy starten", how: "Im Regal ein Spiel öffnen und starten.", why: "", available: true, link: { tab: "steam" }, button: null, mark: null, run: null }, { id: "c", title: "Ton umschalten", how: "Unter Ton das andere Gerät wählen.", why: "", available: true, link: { tab: "dash", part: "audio", el: "audiopanel" }, button: null, mark: null, run: null }, { id: "d", title: "QR-Kopplung", how: "Mit einem zweiten Handy scannen.", why: "", available: true, link: { tab: "system", el: "devices" }, button: null, mark: null, run: null }] };
  const audit = Array.from({ length: 9 }, (_, i) => ({ t: nowS() - i * 3100 - 60, who: i % 3 ? "Handy" : "Hub", what: ["PC aufgeweckt", "Spiel gestartet", "Lautstärke geändert", "Szene ausgeführt", "Prompt an SIG übergeben"][i % 5], pc: "Werkbank", detail: i % 2 ? "" : NAMES[i], ok: i !== 6 }));

  function api(path, q, method, body) {
    const p = path.replace(/^api\//, ""), post = method !== "GET";
    if (p === "auth/info") return json({ trusted: S.mode !== "login", pin: true, pin_numeric: true });
    if (p === "login") { S.mode = "game"; return json({ token: "demo", device: { id: "d1" } }); }
    if (p === "status") return S.mode === "login" ? fail(401, "Anmeldung nötig") : json(message());
    if (S.role === "view" && post) return fail(403, "Dieses Gerät darf nur ansehen.");
    if (p === "wake") { S.mode = "waking"; S.waking = 90; S.wakeAt = Date.now() + 14000; S.next = S.next || "idle"; bump(); return json({ ok: true }); }
    if (p.startsWith("action/")) {
      const a = p.slice(7);
      if (["standby", "sleep", "shutdown"].includes(a)) setTimeout(() => { S.mode = "off"; S.offSince = nowS(); bump(); }, 1500);
      if (a === "volume") { volume = Math.max(0, Math.min(100, body.level != null ? body.level : volume + body.delta)); return json({ ok: true, level: volume }); }
      if (a === "mute") { muted = !muted; return json({ ok: true, muted }); }
      if (a === "audio_output") { audioCur = body.device; return json({ ok: true }); }
      return json({ ok: true, action: a });
    }
    if (p === "history") return json(history(Number(q.get("hours")) || 24));
    if (p === "energy") return json({ today: { day: iso(0), ...cost(1.84) }, week: cost(14.2), month: cost(41.7), days: energyDays, price_ct_kwh: 32, coverage: "GPU + CPU",
      jobs: Array.from({ length: 6 }, (_, i) => ({ name: JOBTITLES[i], tool: "Bildstudio", start: at(i < 3 ? 22.2 + i * .4 : 13.5 + (i - 3) * .35, i < 3 ? 1 : 0), minutes: 9 + i * 3, ...cost(.05 + i * .01) })), games: [{ name: NAMES[0], start: at(19.1, dayOf(19.1)), minutes: 156, ...cost(.71) }, { name: NAMES[1], start: at(20, 2), minutes: 84, ...cost(.38) }] });
    if (p === "health-check") return json({ supported: true, checked: nowS() - 40, issues: S.mode === "empty" ? [] : [{ id: "disk-low:E:", level: "warn", text: "Laufwerk E: hat nur noch 56 GB frei (6 %)." }], disks: [{ mount: "C:", total_gb: 1862, free_gb: 726 }, { mount: "D:", total_gb: 3726, free_gb: 820 }, { mount: "E:", total_gb: 931, free_gb: 56 }], smart: [{ name: "NVMe 2 TB", health: "Healthy" }, { name: "SATA 4 TB", health: "Healthy" }], gpu_driver: "591.44", uptime_days: 3.4 });
    if (p === "stats") return json({ games_weekly: Array.from({ length: 8 }, (_, i) => ({ week: iso(-7 * (7 - i)), minutes: [310, 120, 480, 95, 260, 610, 340, 395][i], top: NAMES[i % 3], top_minutes: 140 })), jobs: { trend: [{ tool: "Bildstudio", recent_min: 2.7, before_min: 3.4, change_pct: -21 }], jobs: JOBTITLES.slice(0, 4).map((name, i) => ({ name, minutes: 12 - i * 2 })) }, usage: Array.from({ length: 14 }, (_, i) => ({ day: iso(i - 13), gpu_avg: i === 5 ? null : 18 + 50 * rnd(i + 9)(), busy_min: 40 + i * 12 })) });
    if (p === "top") return later(900, json(topOf()));
    if (p === "processes") return json({ processes: topOf().cpu.map((x, i) => ({ pid: 4100 + i * 37, name: x.name, cpu_pct: Math.round(x.cpu * 10) / 10, mem_mb: 300 + i * 190, vram_mb: i < 3 ? 900 - i * 200 : 0, protected: x.name === "System" })), vram_available: true });
    if (/^processes\/\d+\/kill$/.test(p)) return json({ ok: true });
    if (p === "programs") return json({ programs });
    if (p.startsWith("programs/")) { const x = programs.find(y => y.id === p.split("/")[1]); x.running = p.endsWith("start"); return json({ detail: "" }); }
    if (p === "power-plan") { if (method === "DELETE") plan = { timer: null, after_job: null, last_error: null }; else if (body) { if (body.timer_minutes) plan.timer = { mode: body.mode, end: nowS() + body.timer_minutes * 60, left_s: body.timer_minutes * 60 }; if (body.after_job) plan.after_job = { mode: body.after_job, waiting_for: "job", grace_left_s: null }; } bump(); return json(plan); }
    if (p === "audio/outputs") return json({ outputs: [["a1", "Kopfhörer (USB)"], ["a2", "Lautsprecher"], ["a3", "Fernseher"]].map(([id, name]) => ({ id, name, default: id === audioCur, communications: false })), current: "" });
    if (p === "guard") return json({ ok: true, enabled: true, conflicts: [] });
    if (p === "jobs/history") return json({ jobs: JOBTITLES.map((title, i) => ({ job_id: "h" + i, tool: i === 4 ? "3D-Werkstatt" : "Bildstudio", title, state: i === 2 ? "error" : "done", message: i === 2 ? "Abgebrochen" : null, started: 0, finished: nowS() - i * 4100 - 200, duration_s: 90 + i * 31 })) });
    if (/^job\/[^/]+\/preview$/.test(p)) return svg(art(500 + job.preview_ver, 832, 1216));
    if (/^job\/[^/]+\/cancel$/.test(p)) { job.cancel_requested = true; setTimeout(() => { job.cancel_requested = false; S.mode = S.mode === "both" ? "game" : "idle"; bump(); }, 2500); return json({ ok: true }); }
    if (p === "screenshot") return later(500, svg(art(77, 1600, 900)));
    if (p === "clipboard") return json({ text: "https://example.org/rezept/kartoffelsuppe" });
    if (p === "claude") return json(claude);
    if (p === "agent") return json({ version: { commit: "a1b2c3d", date: "2026-12-20T18:20:00+01:00" }, head: "a1b2c3d", stale: false, started: nowS() - 34000, uptime_s: 34000, python: "3.13.17", interval_s: 1, loop: { period_s: 1.01, slow: 0, parts: { gpu: { ms: 2.1, max_ms: 14, slow: 0 }, net: { ms: 5.4, max_ms: 6, slow: 0 } } }, lhm: { enabled: true, ok: true, outages: 0 }, nvml: { ok: true, gpu: "RTX 5080", reinits: 0 }, mqtt: { connected: true }, update: { last: "OK: Agent läuft auf a1b2c3d." }, busy: false, errors: [] });
    if (p === "hub") return json({ version: "0.56.0", update_available: false, auto_update: false, unknown_features: [] });
    if (p === "selftest") return later(400, json(selftest()));
    if (p === "practice") return json(practice);
    if (p.startsWith("practice/")) { const x = practice.tests.find(t => t.id === p.split("/")[1]); if (method === "PUT") x.mark = body.state ? { state: body.state, at: nowS(), by: "Handy", note: body.note } : null; return json({ ok: true, started: false }); }
    if (p === "notify") return json({ configured: true, service: "notify.mobile_app_handy", jobs: true, pc_state: true, temp_c: 85, last_error: null });
    if (p === "notify/test") return json({ ok: true });
    if (p === "devices") return json({ devices, current: "d1", kind: "device", public_url: "" });
    if (p.startsWith("devices/")) { if (method === "PATCH") devices.find(d => d.id === p.split("/")[1]).role = body.role; return json({ ok: true }); }
    if (p === "pair") return json({ qr: "data:image/svg+xml," + encodeURIComponent(qr()), url: "http://hub.example:8099/#pair=demo", expires_s: 300 });
    if (p === "audit") return json({ entries: audit });
    if (p === "inbox") { if (post) { const it = { id: "n" + Date.now(), text: body.text, count: body.count, created: nowS(), error: "", final: false }; if (status() === "online") inbox.sent.unshift({ id: it.id, state: "queued", count: body.count, at: nowS() }); else inbox.items.push(it); return json({ id: it.id, ...inbox }); } return json({ ...inbox, available: S.mode !== "empty" }); }
    if (p.startsWith("inbox/")) { const id = p.split("/")[1]; inbox.items = inbox.items.filter(i => i.id !== id); inbox.sent = inbox.sent.filter(i => i.id !== id); return json(inbox); }
    if (p === "gallery") { const lim = Number(q.get("limit")) || 24, off = Number(q.get("offset")) || 0, list = q.get("sort") === "asc" ? PICS.slice().reverse() : PICS; return json({ folders: ["bilder", "videos", "steam-screenshots"], folder: q.get("folder") || "bilder", total: PICS.length, items: list.slice(off, off + lim) }); }
    if (p === "gallery/thumb" || p === "gallery/file") { const x = PICS.find(i => i.name === q.get("name")) || PICS[0], k = p.endsWith("thumb") ? 320 / x.ratio[0] : 1; return later(40 + Math.random() * 160, svg(art(x.seed, Math.round(x.ratio[0] * k), Math.round(x.ratio[1] * k)))); }
    if (p === "gallery/meta") return json({ source: "sidecar", prompt: "a lighthouse in a storm at night, oil painting, heavy waves, warm lamp light", negative: "blurry, text", seed: 418273645, model: "krea-studio-12b", loras: ["oilpaint-v2"], request: "Ein Leuchtturm im Sturm, Ölgemälde" });
    if (p === "browse") { const f = q.get("folder"); return json(!f ? { folder: null, path: "", items: [{ name: "Dokumente", dir: true }, { name: "Downloads", dir: true }], total: 2 } : { folder: f, path: q.get("path") || "", items: [{ name: "Rechnungen", dir: true }, { name: "Notizen.txt", dir: false, size: 4200 }, { name: "Urlaub.zip", dir: false, size: 84e6 }], total: 3 }); }
    if (p === "browse/file") return new Response("Demo");
    if (p === "upload/targets") return json({ targets: ["Eingang", "NAS"], default: "Eingang", max_mb: 4096, folders: true });
    if (p === "steam/games") return json({ games: S.mode === "empty" ? [] : GAMES });
    if (/^steam\/games\/\d+$/.test(p)) return json(GAMES.find(g => g.appid === Number(p.split("/")[2])) || {});
    if (/^steam\/games\/\d+\/launch$/.test(p)) { if (method === "DELETE") { S.pending = null; return json({ ok: true }); } const g = GAMES.find(x => x.appid === Number(p.split("/")[2])); if (status() !== "online") { S.pending = { appid: g.appid, name: g.name }; S.mode = "waking"; S.waking = 90; S.wakeAt = Date.now() + 14000; S.next = "game"; } else { S.mode = "game"; gameSince = nowS(); } bump(); return json({ ok: true }); }
    if (/^steam\/games\/\d+\/stop$/.test(p)) { S.mode = "idle"; bump(); return json({ ok: true, processes: 2 }); }
    if (p.startsWith("steam/games/")) return json({ ok: true, note: "Steam fragt am PC nach." });
    if (p.startsWith("steam/art/")) { const [, , id, kind] = p.split("/"), n = Number(id) - 1000, g = GAMES[n] || GAMES[0]; return later(30 + Math.random() * 120, svg(kind === "cover" ? art(n + 1, 300, 450, g.name) : art(n + 1, 1280, 413))); }
    if (p === "steam/downloads") return json({ items: [{ appid: 1009, name: NAMES[9], state: "downloading", progress: .64, bytes_done: 21.4e9, bytes_total: 33.5e9 }], update_required: 1 });
    if (p === "steam/status") return json({ steam_running: true, libraries: [{ name: "D:", free_gb: 820, total_gb: 3726, games_gb: 610 }, { name: "E:", free_gb: 56, total_gb: 931, games_gb: 512 }] });
    if (p.startsWith("steam/griddb/thumb/")) return svg(art(900 + Number(p.split("/").pop()), 300, 450));
    if (p.startsWith("steam/griddb/")) return json({ items: Array.from({ length: 12 }, (_, i) => ({ id: i, width: 600, height: 900, style: "alternate", nsfw: false })), page: 0, has_more: false });
    if (p.startsWith("steam/open/")) return json({ ok: true });
    if (p === "scenes") { if (post) { scenes.push({ ...body, id: "s" + Date.now() }); return json({ ok: true }); } return json({ scenes: S.mode === "empty" ? [] : scenes, limits: { max_steps: 30, max_wait_s: 300, actions: ["lock", "sleep", "standby", "shutdown", "restart", "monitor_off", "display", "mute", "volume", "audio_output", "media_play_pause", "media_next", "media_prev"] } }); }
    if (/^scenes\/[^/]+\/run$/.test(p)) { runScene(scenes.find(s => s.id === p.split("/")[1])); return json({ ok: true }); }
    if (p === "scenes/cancel") { if (sceneRun) sceneRun.state = "cancelled"; return json({ ok: true }); }
    if (p.startsWith("scenes/")) { const id = p.split("/")[1]; if (method === "DELETE") scenes = scenes.filter(s => s.id !== id); else scenes = scenes.map(s => (s.id === id ? { ...body, id } : s)); return json({ ok: true }); }
    if (p === "schedules") { if (post) schedules.push({ ...body, id: "z" + Date.now(), text: body.time + " Uhr", next: iso(1), skip_date: null }); return json({ schedules: S.mode === "empty" ? [] : schedules, timezone: "Europe/Berlin" }); }
    if (/^schedules\/[^/]+\/skip$/.test(p)) { const z = schedules.find(s => s.id === p.split("/")[1]); z.skip_date = method === "DELETE" ? null : z.next; return json({ ok: true }); }
    if (p.startsWith("schedules/")) { const id = p.split("/")[1]; if (method === "DELETE") schedules = schedules.filter(s => s.id !== id); else schedules = schedules.map(s => (s.id === id ? { ...s, ...body } : s)); return json({ ok: true }); }
    if (p === "remote") return json({ available: true, pin_set: true, open: false, left_s: 0 });
    if (p === "remote/session") return json({ left_s: 300 });
    if (p === "remote/input") return json({ ok: true });
    return fail(404, "Demo: " + p);
  }
  const dayOf = h => (new Date().getHours() + new Date().getMinutes() / 60 >= h ? 0 : 1);
  function at(h, back) { const d = new Date(); d.setDate(d.getDate() - back); d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0); return d.getTime() / 1000; }
  function qr() { const r = rnd(5), c = []; for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) { const f = (x < 7 && y < 7) || (x > 17 && y < 7) || (x < 7 && y > 17), e = f && (Math.max(Math.abs((x < 7 ? 3 : 21) - x), Math.abs((y < 7 ? 3 : 21) - y)) !== 2); if (f ? e : r() < .48) c.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`); } return `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250" viewBox="-1 -1 27 27"><rect x="-1" y="-1" width="27" height="27" fill="#fff"/>${c.join("")}</svg>`; }
  function runScene(s) {
    sceneRun = { name: s.name, state: "running", started: nowS(), error: "", steps: s.steps.map((x, i) => ({ label: ({ program_stop: "Programm beenden", game_launch: "Spiel starten", action: "PC-Aktion", ha_scene: "Home-Assistant-Szene", power_plan: "Energie-Plan" })[x.type] + (x.name && x.type !== "action" ? ": " + x.name : ""), state: i ? "pending" : "running" })) };
    s.steps.forEach((x, i) => setTimeout(() => { if (!sceneRun || sceneRun.state !== "running") return; sceneRun.steps[i].state = "ok"; if (sceneRun.steps[i + 1]) sceneRun.steps[i + 1].state = "running"; else { sceneRun.state = "ok"; if (s.id === "s1") { S.mode = "game"; gameSince = nowS(); } } bump(); }, 1400 * (i + 1)));
    bump();
  }
  const bump = () => socks.forEach(s => s.tick());

  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href), i = url.pathname.indexOf("/api/");
    if (i < 0) return realFetch(input, init);
    let body = null; try { body = init && init.body && typeof init.body === "string" ? JSON.parse(init.body) : null; } catch (e) { /* binary */ }
    await later(30);
    return api(url.pathname.slice(i + 1), url.searchParams, (init && init.method) || "GET", body);
  };
  window.PccDemo = { S, set(mode) { S.mode = mode; S.next = null; if (mode === "off") S.offSince = nowS(); if (mode === "waking") { S.waking = 90; S.wakeAt = Date.now() + 14000; } if (mode === "game") gameSince = nowS() - 4360; bump(); }, art, bump };
  if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.resolve();
})();
