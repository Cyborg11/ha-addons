"use strict";
// Command field ("Was soll der PC tun?", Ctrl K or the magnifier): one place for everything. Finds games, programs, scenes, tiles, settings
// and parts of the PC, understands "in 30 Minuten aus", "Lautstärke 40" or an address, and offers any other text to SIG or the clipboard.
// It only calls what the pages offer anyway: same guard, same questions, same rights. A design adds its own commands with pccCommand.add().
(function () {
  const sheet = $("cmd_sheet"), input = $("cmd_q"), list = $("cmd_list"), MAX = 9;
  let rows = [], sel = 0, data = { games: [], programs: [], scenes: [], audio: [] }, loadedFor = "", seq = 0;

  const fold = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");
  const has = f => !f || features.includes(f);
  const online = () => (states[current] || {}).status === "online";
  const act = (name, body, text) => pccAct(name, body || {}, text ?? pccActDone[name]);
  const sure = (q, o, fn) => async () => { if (await ask(q, o)) fn(); };

  // Fixed commands. w = further words people type, on = needs a running PC (default), f = feature
  const FIXED = [
    { t: "PC sperren", w: "lock sperre abmelden", i: "lock", run: () => act("lock") },
    { t: "Energiesparmodus", w: "schlafen standby aus schlaf legen", i: "standby", f: "standby", run: sure("In den Energiesparmodus?", { ok: "Schlafen legen" }, () => act("standby")) },
    { t: "Herunterfahren", w: "aus ausschalten shutdown runterfahren", i: "power", run: sure("PC jetzt herunterfahren? Nicht gespeicherte Arbeit geht verloren.", { ok: "Herunterfahren", danger: true }, () => act("shutdown")) },
    { t: "Neu starten", w: "restart reboot neustart", i: "restart", run: sure("PC jetzt neu starten? Nicht gespeicherte Arbeit geht verloren.", { ok: "Neu starten", danger: true }, () => act("restart")) },
    { t: "Ruhezustand", w: "hibernate sleep aus", i: "sleep", run: sure("Ruhezustand jetzt starten?", { ok: "Ruhezustand" }, () => act("sleep")) },
    { t: "Stumm schalten", w: "mute ton aus an leise", i: "mute", run: async () => { const d = await act("mute", {}, ""); if (d) toast(d.muted ? "Stumm" : "Ton an", true); } },
    { t: "Play/Pause", w: "musik video wiedergabe anhalten weiter", i: "play", run: () => act("media_play_pause") },
    { t: "Nächster Titel", w: "musik weiter skip next", i: "next", run: () => act("media_next") },
    { t: "Voriger Titel", w: "musik zuruck prev", i: "prev", run: () => act("media_prev") },
    { t: "Lauter", w: "ton volume lautstarke hoch", i: "audio", run: async () => { const d = await act("volume", { delta: 10 }, ""); if (d) toast("Lautstärke " + d.level, true); } },
    { t: "Leiser", w: "ton volume lautstarke runter", i: "audio", run: async () => { const d = await act("volume", { delta: -10 }, ""); if (d) toast("Lautstärke " + d.level, true); } },
    { t: "Screenshot ansehen", w: "bildschirm foto bild", i: "camera", f: "screenshot", el: "shot_btn", run: () => { reveal($("shot_btn")); $("shot_btn").click(); } },
    { t: "Bildschirm ausschalten", w: "monitor aus dunkel", i: "screenoff", f: "monitor_off", run: sure("Bildschirme am PC ausschalten?", { ok: "Ausschalten" }, () => act("monitor_off")) },
    { t: "Anzeige erweitern", w: "display monitor extend zwei", i: "extend", f: "display", run: () => act("display", { mode: "extend" }) },
    { t: "Anzeige duplizieren", w: "display monitor clone spiegeln", i: "clone", f: "display", run: () => act("display", { mode: "clone" }) },
    { t: "Nur PC-Bildschirm", w: "display monitor anzeige intern", i: "one", f: "display", run: sure("Nur den Hauptbildschirm nutzen? Der zweite wird dunkel.", { ok: "Umschalten" }, () => act("display", { mode: "internal" })) },
    { t: "Nur Zweitbildschirm", w: "display monitor anzeige fernseher tv extern", i: "two", f: "display", run: sure("Nur den zweiten Bildschirm nutzen? Der PC-Bildschirm wird dunkel.", { ok: "Umschalten" }, () => act("display", { mode: "external" })) },
    { t: "Zwischenablage vom PC holen", w: "clipboard kopieren text", i: "input", f: "clipboard_read", el: "clippanel", run: () => { reveal($("clippanel")); $("clip_get").click(); } },
    { t: "Fernbedienung", w: "maus tastatur touchpad remote", i: "input", f: "remote_input", el: "remotepanel", run: () => reveal($("remotepanel")) },
    { t: "Zufälliges Spiel", w: "spiel random wurfel", i: "dice", f: "steam", el: "st_random", run: async () => { showTab("steam"); await pccGames.list(); $("st_random").click(); } },
    { t: "Datei senden", w: "upload hochladen", i: "files", el: "upload", run: () => reveal($("upload")) },
    { t: "Gerät koppeln", w: "qr handy pairing", i: "system", el: "devices", run: () => { $("pair_btn").click(); reveal($("devices")); } },
    { t: "Selbsttest", w: "prufen test diagnose", i: "system", el: "selftestpanel", run: () => reveal($("selftestpanel")) },
    { t: "Agent neu starten", w: "restart companion", i: "restart", run: sure("Agent neu starten? Das Dashboard ist danach kurz offline.", { ok: "Neu starten" }, () => act("restart_agent")) },
    { t: "Dauer-Display", w: "vollbild uhr anzeige altes handy", i: "clock", any: true, run: () => $("dispbtn").click() },
    ...PccDesign.list.filter(d => d.id !== PccDesign.id && !d.error).map(d => ({ t: "Design: " + d.name, w: "aussehen oberflache theme wechseln umschalten", i: "design", any: true, run: () => PccDesign.use(d.id) })),
  ];
  const PARTS = { gpu: ["Grafikkarte", "gpu temperatur last vram grafik"], cpu: ["Prozessor", "cpu kerne threads prozesse"], ram: ["Arbeitsspeicher", "ram speicher"], disk: ["Laufwerke", "festplatte ssd platz speicher"], net: ["Netzwerk", "internet download upload"], energy: ["Strom", "kosten energie watt verbrauch"], health: ["Zustand", "gesundheit hinweise statistik spielzeit"], screen: ["Bildschirm", "job fps monitor anzeige"], audio: ["Ton", "lautstarke kopfhorer lautsprecher audio"], input: ["Eingabe", "maus tastatur zwischenablage link"], power: ["Ein und aus", "energie plan timer spater ausschalten"] };
  // Areas under the names every design uses; what they are called here stands on their buttons
  const AREAS = { dash: ["pc", ""], steam: ["games", "steam bibliothek spiele"], gallery: ["gallery", "galerie bilder"], tools: ["tools", ""], files: ["files", "upload browser"], auto: ["auto", "szenen zeitplane automatik"], claude: ["claude", ""], system: ["system", "gerate protokoll selbsttest einstellungen"] };
  function places() {
    const out = [];
    for (const b of document.querySelectorAll("#tabs [data-tab], .view [data-go]")) {
      const v = b.dataset.tab || b.closest(".view").dataset.view, sub = b.dataset.go, page = sub && viewEl(v).querySelector('[data-sub="' + sub + '"]');
      if (b.hidden || !tabAllowed(v) || (v === HOME && !sub)) continue;
      const names = [v, ...(page ? (page.dataset.area || "").split(" ") : [])].filter(n => AREAS[n]);
      out.push({ t: b.textContent.trim(), w: names.map(n => AREAS[n][1]).join(" "), i: names.length ? AREAS[names[names.length - 1]][0] : "right", s: "Bereich", run: () => swap(() => { showTab(v); if (sub) { showSub(sub); place(); } }) });
    }
    return out;
  }

  async function load() {
    const key = current + "|" + online();
    if (loadedFor === key) return;
    loadedFor = key;
    const get = async (path, pick) => { try { const r = await fetch(pcq(path), { headers: authHeaders() }); return r.ok ? pick(await r.json()) || [] : []; } catch (e) { return []; } };
    data.scenes = await get("api/scenes", d => d.scenes); paint();
    if (!online()) return;
    if (has("steam") && window.pccGames) { data.games = await pccGames.list(); paint(); }
    if (has("programs")) { data.programs = await get("api/programs", d => d.programs); paint(); }
    if (has("audio_output")) { data.audio = await get("api/audio/outputs", d => d.outputs); paint(); }
  }

  function all() {
    const m = states[current] || {}, on = online(), out = [];
    if (m.status === "offline" && m.wol_configured && !agentDown(m)) out.push({ t: "PC aufwecken", w: "wecken an anschalten einschalten start wake", i: "power", base: 5, run: wakePc });
    for (const c of FIXED) if ((on || c.any) && has(c.f) && (!c.el || $(c.el).closest(".view"))) out.push(c);          // el: the block it belongs to, a design may leave it out
    for (const s of data.scenes) out.push({ t: s.name, w: "szene " + s.name, i: "auto", s: "Szene", base: 1, run: () => { const b = [...$("scene_chips").children].find(x => x.textContent.endsWith(s.name)); if (b) b.click(); } });
    if (on) {
      const run = (m.snapshot && m.snapshot.steam && m.snapshot.steam.running) || {};
      for (const g of data.games) {
        const live = run.appid === g.appid;
        out.push({ t: live ? g.name + " beenden" : g.name, w: "spiel starten spielen zocken", s: live ? "läuft gerade" : g.launchable ? "Spiel starten" : "Spiel", g, base: 1 + (live ? 2 : 0), run: () => { pccGames.open(g.appid); if (live) $("st_stop").click(); else if (g.launchable) $("st_launch").click(); } });
      }
      for (const p of data.programs) out.push({ t: p.name, w: "programm app starten beenden", i: "tools", s: p.running ? "Programm beenden" : "Programm starten", base: 1, run: () => { showTab("tools"); setTimeout(() => { const r = [...document.querySelectorAll("#prog_list .item")].find(x => x.querySelector("b").textContent === p.name); if (r) r.querySelector("button").click(); }, 700); } });
      for (const o of data.audio) if (!o.default) out.push({ t: "Ton auf " + o.name, w: "audio ausgabe kopfhorer lautsprecher", i: "audio", run: () => act("audio_output", { device: o.id }, "Ton kommt jetzt aus: " + o.name) });
      for (const [id, [t, w]] of Object.entries(PARTS)) if (partEl(id)) out.push({ t, w, i: { gpu: "pc", cpu: "pc", ram: "pc", disk: "pc", net: "pc", energy: "pc", health: "pc" }[id] || id, s: "Ansehen", run: () => openPart(id) });
      out.push(...places());
    }
    for (const t of m.tools || []) if (t.state !== "pc_off" && t.state !== "waking") out.push({ t: t.name, w: "tool web seite offnen " + (t.group || ""), i: "out", s: "Öffnen", run: () => window.open(t.url, "_blank", "noopener") });
    return out;
  }

  // Sentences with a number in them, addresses, free text
  function parsed(q) {
    const f = fold(q), out = [], on = online();
    let m = /(\d+)\s*(min|minuten?|m|std|stunden?|h)\b/.exec(f);
    if (on && m && has("power_plan")) {
      const k = Number(m[1]) * (/^(std|stund|h)/.test(m[2]) ? 60 : 1), mode = /schlaf|standby|spar/.test(f) && has("standby") ? "standby" : /ruhe/.test(f) ? "sleep" : "shutdown";
      if (k >= 1 && k <= 1440) out.push({ t: "In " + span(k * 60) + " " + { standby: "schlafen legen", sleep: "in den Ruhezustand", shutdown: "herunterfahren" }[mode], i: "clock", s: "Timer stellen", run: async () => {
        try { const r = await fetch(pcq("api/power-plan"), { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ timer_minutes: k, mode }) }), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.detail || "Fehler " + r.status); toast("Timer gestellt: in " + span(k * 60), true); } catch (e) { toast(e.message, false); }
      } });
    }
    m = /(?:laut|lautstarke|volume|ton|vol)\D{0,4}(\d{1,3})|^(\d{1,3})\s*(?:%|prozent)$/.exec(f);
    if (on && m) { const v = Math.min(100, Number(m[1] || m[2])); out.push({ t: "Lautstärke " + v, i: "audio", s: "Einstellen", run: () => act("volume", { level: v }, "Lautstärke " + v) }); }
    if (on && /^(https?:\/\/\S+|[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?)$/i.test(q)) { const u = /^https?:/i.test(q) ? q : "https://" + q; out.push({ t: q, i: "out", s: "Am PC öffnen", run: () => act("open_url", { url: u }, "Link am PC geöffnet") }); }
    return out;
  }
  function freeText(q) {
    const out = [];
    if (q.length > 3 && has("sig_send")) out.push({ t: "„" + q + "“ malen lassen", i: "gallery", s: "Prompt für SIG", run: () => { reveal($("inboxpanel")); $("ib_text").value = q; $("ib_text").focus(); } });
    if (q.length > 1 && online() && has("clipboard")) out.push({ t: "In die Zwischenablage des PCs", i: "input", s: "Text kopieren", run: () => act("clipboard_set", { text: q }, "Liegt in der Zwischenablage des PCs") });
    return out;
  }

  function score(c, words) {
    const t = fold(c.t), hay = t + " " + fold(c.w || "");
    let sum = c.base || 0;
    for (const w of words) {
      if (t.startsWith(w)) sum += 12; else if (t.includes(" " + w)) sum += 9; else if ((" " + hay).includes(" " + w)) sum += 6; else if (hay.includes(w)) sum += 3; else return -1;
    }
    return sum - t.length / 60;
  }

  function find(q) {
    if (!q) {
      const base = all(), m = states[current] || {}, pick = t => base.find(c => c.t === t), recent = data.games.filter(g => g.launchable).slice(0, 3).map(g => base.find(c => c.g === g));
      return [pick("PC aufwecken"), ...base.filter(c => c.s === "läuft gerade"), ...base.filter(c => c.s === "Szene").slice(0, 3), ...recent, pick("PC sperren"), pick("Energiesparmodus"), pick("Stumm schalten"), pick("Screenshot ansehen"), ...FIXED.filter(c => c.start)].filter((c, i, a) => c && a.indexOf(c) === i && (m.status === "online" || c.any || c.s === "Szene" || c.t === "PC aufwecken")).slice(0, MAX);
    }
    const words = fold(q).split(/\s+/).filter(Boolean);
    const hits = all().map(c => [score(c, words), c]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, MAX).map(x => x[1]);
    return [...parsed(q), ...hits, ...freeText(q)].slice(0, MAX + 2);
  }

  function paint() {
    if (sheet.hidden) return;
    const q = input.value.trim();
    rows = find(q); sel = Math.min(sel, Math.max(0, rows.length - 1));
    list.textContent = "";
    rows.forEach((c, i) => {
      const b = mk("button", null, "cmdrow" + (i === sel ? " sel" : "")); b.type = "button"; b.id = "cmd_" + i; b.setAttribute("role", "option"); b.setAttribute("aria-selected", i === sel); b.tabIndex = -1;
      if (c.g) { const img = mk("img"); img.alt = ""; pccGames.cover(img, c.g); b.append(img); } else b.append(icon(c.i || "right"));
      b.append(mk("span", c.t)); if (c.s) b.append(mk("small", c.s));
      b.onclick = () => go(i); b.onpointermove = () => { if (sel !== i) { sel = i; mark(); } };
      list.append(b);
    });
    if (!rows.length) list.append(mk("p", "Nichts gefunden.", "cmdgroup"));
    $("cmd_hint").hidden = !!q;
    mark();
  }
  function mark() {
    [...list.children].forEach((b, i) => { b.classList.toggle("sel", i === sel); b.setAttribute("aria-selected", i === sel); });
    const b = list.children[sel]; if (b) { input.setAttribute("aria-activedescendant", b.id); b.scrollIntoView({ block: "nearest" }); }
  }
  function go(i) { const c = rows[i]; if (!c) return; close(); buzz(8); setTimeout(() => c.run(), 60); }

  function open() {
    if (role !== "full" || view === "login" || view === "" || !sheet.hidden) return;
    sheet.hidden = false; input.value = ""; sel = 0; const my = ++seq;
    paint(); input.focus();
    load().then(() => { if (my === seq) paint(); });
  }
  function close() { sheet.hidden = true; input.blur(); }
  $("cmd_close").onclick = close;
  sheet.onclick = e => { if (e.target === sheet) close(); };
  input.oninput = () => { sel = 0; paint(); };
  input.onkeydown = e => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, rows.length); mark(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + rows.length) % Math.max(1, rows.length); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); go(sel); }
  };
  document.addEventListener("keydown", e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (sheet.hidden) open(); else close(); }
    else if (e.key === "/" && !typing && !e.ctrlKey && !e.altKey && !document.querySelector(".sheet:not([hidden]), #viewer:not([hidden])")) { e.preventDefault(); open(); }
  });
  window.addEventListener("pcc:pc", () => { loadedFor = ""; data = { games: [], programs: [], scenes: [], audio: [] }; });
  window.addEventListener("pcc:status", () => { if (!sheet.hidden) load(); });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelectorAll('[data-do="search"] kbd').forEach(k => { k.textContent = "⌘ K"; });
  // add: [{t: title, w: further words, i: icon, any: also without a running PC, start: show before anything is typed, run}]
  window.pccCommand = { open, find, add: list => FIXED.push(...list) };
})();
