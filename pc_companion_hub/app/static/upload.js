"use strict";
// Dateitransfer: Handy -> PC/NAS. XHR (wegen Upload-Fortschritt), eine Datei nach der anderen.
// Ordner: Zuerst legt der Agent einen neuen Ordner an (/api/upload/folder), dann kommt jede Datei mit folder=<Ordner>/<Unterordner>.
(function () {
  const $ = id => document.getElementById(id);
  const token = () => { try { return localStorage.getItem("pcc_ui_token") || ""; } catch (e) { return ""; } };
  const SHARE_CACHE = "pcc-share";
  const RETRIES = 3, RETRY_MS = 5000;            // Ordner: kurze Aussetzer (WLAN, Agent-Neustart) abwarten
  const canPickDir = "webkitdirectory" in document.createElement("input");
  let status = "offline", targetsLoaded = false, flushing = false, folders = false;

  async function loadTargets() {
    if (targetsLoaded) return;
    try {
      const r = await fetch(pcq("api/upload/targets"), { headers: { Authorization: "Bearer " + token() } });
      if (!r.ok) return;
      const d = await r.json();
      $("up_target").innerHTML = "";
      for (const t of d.targets) {
        const o = document.createElement("option");
        o.value = t; o.textContent = t; if (t === d.default) o.selected = true;
        $("up_target").appendChild(o);
      }
      $("up_limit").textContent = "max. " + d.max_mb + " MB";
      folders = !!d.folders;                     // ältere Agenten können keine Ordner
      $("up_pick_dir").hidden = !(folders && canPickDir);
      targetsLoaded = true;
    } catch (e) { /* später erneut */ }
  }

  function row(name) {
    const el = document.createElement("div");
    el.className = "uprow";
    el.innerHTML = '<span class="n"></span><progress max="1" value="0"></progress><span class="s">…</span>';
    el.querySelector(".n").textContent = name;
    $("up_list").prepend(el);
    const p = el.querySelector("progress"), s = el.querySelector(".s");
    return {
      set: f => { p.value = f; s.textContent = Math.round(f * 100) + " %"; },
      done: t => { p.value = 1; s.textContent = "✓ " + t; el.classList.add("ok"); },
      fail: t => { s.textContent = "✗ " + t; el.classList.add("err"); },
    };
  }

  // Eine Zeile je Ordner (statt hunderter Zeilen): Name, „12 von 340“, Fortschritt nach Bytes, darunter die Fehler.
  function folderRow(name, count) {
    const el = document.createElement("div");
    el.className = "uprow";
    el.innerHTML = '<span class="n"></span><progress max="1" value="0"></progress><span class="s">…</span><span class="e"></span>';
    const n = el.querySelector(".n"), p = el.querySelector("progress"), s = el.querySelector(".s"), e = el.querySelector(".e");
    let label = name;
    const paint = done => { n.textContent = label + "/ · " + done + " von " + count; };
    paint(0);
    $("up_list").prepend(el);
    return {
      named: (real, done) => { label = real; paint(done); },
      set: (f, done) => { p.value = f; s.textContent = Math.round(f * 100) + " %"; paint(done); },
      note: t => { s.textContent = t; },
      done: (t, bad) => { if (!bad) p.value = 1; s.textContent = (bad ? "✗ " : "✓ ") + t; el.classList.add(bad ? "err" : "ok"); },
      errors: list => {
        const shown = list.slice(0, 5).map(f => f.path + (f.msg ? " (" + f.msg + ")" : ""));
        e.textContent = shown.join(", ") + (list.length > 5 ? " und " + (list.length - 5) + " weitere" : "");
      },
    };
  }

  /* ---- Zuletzt gesendet (nur in diesem Browser gemerkt) ---- */
  const RECENT_KEY = "pcc_recent_uploads";
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch (e) { return []; } };
  function remember(entry) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...recent()].slice(0, 20))); } catch (e) { /* ohne Speicher */ }
    paintRecent();
  }
  function paintRecent() {
    const list = recent(), box = $("up_recent");
    $("up_recent_box").hidden = !list.length;
    box.textContent = "";
    for (const e of list) {
      const el = document.createElement("div");
      el.className = "devrow" + (e.ok ? "" : " bad");
      const info = document.createElement("div"), b = document.createElement("b"), sm = document.createElement("small");
      b.textContent = (e.ok ? "✓ " : "✗ ") + e.name;
      sm.className = "muted";
      sm.textContent = new Date(e.t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " · " + (e.target || "Standard") + (e.msg ? " · " + e.msg : "");
      info.append(b, document.createElement("br"), sm);
      el.append(info);
      box.append(el);
    }
  }
  $("up_clear").onclick = () => { try { localStorage.removeItem(RECENT_KEY); } catch (e) { /* egal */ } paintRecent(); };

  // Eine Datei hochladen; Ergebnis {ok, status, msg, d}. onProgress bekommt den Anteil 0..1.
  function put(blob, name, target, folder, onProgress) {
    return new Promise(resolve => {
      const x = new XMLHttpRequest();
      let url = pcq("api/upload?filename=" + encodeURIComponent(name));
      if (target) url += "&target=" + encodeURIComponent(target);
      if (folder) url += "&folder=" + encodeURIComponent(folder);
      x.open("POST", url);
      x.setRequestHeader("Authorization", "Bearer " + token());
      x.setRequestHeader("Content-Type", "application/octet-stream");
      x.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = () => {
        let d = {};
        try { d = JSON.parse(x.responseText); } catch (e) {}
        resolve({ ok: x.status === 200, status: x.status, d, msg: x.status === 200 ? "" : (d.detail || "Fehler " + x.status) });
      };
      x.onerror = () => resolve({ ok: false, status: 0, d: {}, msg: "Verbindung abgebrochen" });
      x.send(blob);
    });
  }

  async function send(blob, name, target) {
    const r = row(name);
    const res = await put(blob, name, target, null, f => r.set(f));
    if (res.ok) r.done(res.d.filename || name); else r.fail(res.msg);
    remember({ name, target, ok: res.ok, msg: res.msg, t: Date.now() });
    return res.ok;
  }

  const transient = code => code === 0 || code === 409 || code === 502 || code === 503;   // PC/Agent kurz weg
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Bildschirm anlassen, solange ein Ordner läuft (sonst hält Android die Seite an). Ohne Wake-Lock-API: nichts.
  async function keepAwake() {
    try { return navigator.wakeLock ? await navigator.wakeLock.request("screen") : null; } catch (e) { return null; }
  }

  async function sendFolder(name, list, target) {
    const total = list.reduce((s, it) => s + (it.file ? it.file.size : 0), 0) || 1;
    const r = folderRow(name, list.length);
    const finish = (ok, msg) => remember({ name: name + "/ (" + list.length + " Dateien)", target, ok, msg, t: Date.now() });
    let folder;
    try {
      let url = pcq("api/upload/folder?name=" + encodeURIComponent(name));
      if (target) url += "&target=" + encodeURIComponent(target);
      const res = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token() } });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || "Fehler " + res.status);
      folder = d.folder;
    } catch (e) {
      const msg = e instanceof TypeError ? "Verbindung abgebrochen" : e.message;
      r.done(msg, true); finish(false, msg);
      return false;
    }
    r.named(folder, 0);
    const wake = await keepAwake();
    const failed = [];
    let sent = 0, done = 0, aborted = "";
    try {
      for (const it of list) {
        if (!it.file) { failed.push({ path: it.path, msg: "nicht lesbar" }); done++; continue; }
        const sub = it.sub ? folder + "/" + it.sub : folder;
        let res;
        for (let attempt = 0; ; attempt++) {
          res = await put(it.file, it.file.name, target, sub, f => r.set((sent + f * it.file.size) / total, done));
          if (res.ok || !transient(res.status) || attempt >= RETRIES) break;
          r.note("wartet …");
          await sleep(RETRY_MS * (attempt + 1));
        }
        sent += it.file.size; done++;
        r.set(sent / total, done);
        if (!res.ok) {
          failed.push({ path: it.path, msg: res.msg });
          if (transient(res.status)) { aborted = res.msg; break; }   // PC bleibt weg: Rest nicht einzeln scheitern lassen
        }
      }
    } finally {
      if (wake) wake.release().catch(() => {});
    }
    r.errors(failed);
    if (aborted) {
      const msg = "abgebrochen nach " + done + " von " + list.length + ": " + aborted;
      r.done(msg, true); finish(false, msg);
      return false;
    }
    if (failed.length) {
      const msg = failed.length + " Fehler";
      r.done(msg, true); finish(false, msg);
      return false;
    }
    r.done("fertig", false); finish(true, folder !== name ? "als „" + folder + "“" : "");
    return true;
  }

  // Auswahl und Ablage als [{file, path}]; bei Ordnern steht der Ordnername vorn im Pfad („Urlaub/Strand/a.jpg“).
  const fromFiles = files => Array.from(files || []).map(f => ({ file: f, path: f.webkitRelativePath || f.name }));

  async function walk(entry, prefix, out) {
    const path = prefix + entry.name;
    if (entry.isFile) {
      try { out.push({ file: await new Promise((res, rej) => entry.file(res, rej)), path }); }
      catch (e) { out.push({ file: null, path }); }
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {                                   // readEntries liefert in Portionen, bis es leer zurückkommt
        let batch;
        try { batch = await new Promise((res, rej) => reader.readEntries(res, rej)); }
        catch (e) { out.push({ file: null, path: path + "/" }); break; }
        if (!batch.length) break;
        for (const child of batch) await walk(child, path + "/", out);
      }
    }
  }

  // Muss synchron im drop-Ereignis beginnen: Danach gibt dataTransfer seine Einträge nicht mehr heraus.
  function fromDrop(dt) {
    const items = Array.from((dt && dt.items) || []).filter(i => i.kind === "file");
    const entries = items.map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
    if (!entries.length || entries.some(e => !e)) return Promise.resolve(fromFiles(dt && dt.files));
    return (async () => { const out = []; for (const e of entries) await walk(e, "", out); return out; })();
  }

  async function take(items) {
    if (!items.length) return;
    if (status !== "online") { $("up_msg").textContent = "PC ist nicht online."; return; }
    $("up_msg").textContent = "";
    await loadTargets();
    const target = $("up_target").value;
    const loose = [], groups = new Map();
    for (const it of items) {
      const parts = it.path.split("/");
      if (parts.length < 2) { loose.push(it); continue; }
      if (!groups.has(parts[0])) groups.set(parts[0], []);
      groups.get(parts[0]).push({ ...it, sub: parts.slice(1, -1).filter(Boolean).join("/") });
    }
    if (groups.size && !folders) $("up_msg").textContent = "Ordner senden braucht ein Update des Agenten am PC. Einzelne Dateien gehen trotzdem.";
    for (const it of loose) {
      if (it.file) await send(it.file, it.file.name, target);
      else row(it.path).fail("nicht lesbar");
    }
    if (folders) for (const [name, list] of groups) await sendFolder(name, list, target);
  }
  $("up_pick").onclick = () => $("up_files").click();
  $("up_files").onchange = async e => { const items = fromFiles(e.target.files); e.target.value = ""; await take(items); };
  $("up_pick_dir").onclick = () => $("up_dir").click();
  $("up_dir").onchange = async e => {
    const items = fromFiles(e.target.files); e.target.value = "";
    if (!items.length) { $("up_msg").textContent = "Im Ordner sind keine Dateien (leere Ordner werden nicht übertragen)."; return; }
    await take(items);
  };

  /* ---- Ablagefläche (Ziehen und Ablegen am PC/Tablet, Antippen am Handy) ---- */
  const drop = $("up_drop");
  drop.onclick = () => $("up_files").click();
  drop.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("up_files").click(); } };
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => { fromDrop(e.dataTransfer).then(take); });
  paintRecent();

  // --- Android-Teilen-Ziel: der Service Worker legt geteilte Dateien im Cache ab ---
  async function flushShared() {
    if (flushing || status !== "online" || !("caches" in window)) return;
    flushing = true;
    try {
      const cache = await caches.open(SHARE_CACHE);
      const keys = await cache.keys();
      if (!keys.length) return;
      await loadTargets();
      $("up_msg").textContent = "";
      for (const req of keys) {
        const res = await cache.match(req);
        const name = decodeURIComponent(res.headers.get("X-Filename") || "upload");
        const ok = await send(await res.blob(), name, $("up_target").value);
        if (ok) await cache.delete(req);
      }
    } catch (e) { /* bleibt im Cache, nächster Versuch bei „online“ */ }
    finally { flushing = false; }
  }

  async function sharedCount() {
    try { return "caches" in window ? (await (await caches.open(SHARE_CACHE)).keys()).length : 0; } catch (e) { return 0; }
  }

  window.addEventListener("pcc:pc", () => { targetsLoaded = false; folders = false; $("up_pick_dir").hidden = true; });   // jeder PC hat eigene Zielordner
  window.addEventListener("pcc:status", async ev => {
    status = ev.detail;
    if (status === "online") { await loadTargets(); flushShared(); }
    else if (await sharedCount()) $("up_msg").textContent = "Geteilte Dateien warten, bis der PC online ist.";
  });

  if (new URLSearchParams(location.search).has("share")) history.replaceState(null, "", location.pathname);
})();
