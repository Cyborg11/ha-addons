"use strict";
// Practice tests (PC-Companion Phase 12.6, part B) in Steuerung › Geräte & Protokoll: the checks only the real PC and phone can answer.
// Each test can be marked "works" or "problem" (kept in the hub with date and device). Some have a button for exactly that one action,
// the others jump to the place in the app where the test happens. A running button test also shows on the offline and waking pages.
(function () {
  const $ = id => document.getElementById(id);
  const list = $("pt_list"), sum = $("pt_sum");
  if (!list) return;
  const ctrl = document.querySelector('[data-view="ctrl"]');
  const area = document.querySelector('.subview[data-sub="devices"]');
  const mk = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const TAB = { dash: "Zum Dashboard", tools: "Zu den Tools", files: "Zu Dateien", steam: "Zu den Spielen", claude: "Zu Claude" };
  const SUB = { control: "Zu Steuern", scenes: "Zur Automatik", devices: "Zur Kopplung" };
  const SHOW_DONE_S = 600;                                       // a finished run stays visible this long (also after a failed wake)
  const expanded = new Set();
  let active = false, loadId = 0, lastState = null;

  const day = ts => new Date(ts * 1000).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  const when = ts => new Date(ts * 1000).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  async function call(method, path, body) {
    const init = { method, headers: authHeaders() };
    if (body !== undefined) { init.headers = { ...authHeaders(), "Content-Type": "application/json" }; init.body = JSON.stringify(body); }
    const r = await fetch(pcq(path), init);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 428 ? "Ohne PIN passiert nichts." : (d.detail || ("Fehler " + r.status)));
    return d;
  }

  function go(link) {
    showTab(link.tab);
    if (link.sub) showSub(link.sub);
    const el = link.el && $(link.el);
    if (el && !el.hidden) { if (el.tagName === "DETAILS") el.open = true; setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }
    else window.scrollTo({ top: 0 });
  }

  async function mark(t, state, note, msg) {
    try { await call("PUT", "api/practice/" + t.id, { state, note }); load(); }
    catch (e) { msg.textContent = e.message; }
  }

  async function press(t, btn, msg) {
    if (t.button.kind === "standby_wake" && !confirm("Den PC jetzt in den Energiesparmodus schicken und danach wieder aufwecken?\n\n"
      + "Laufende Spiele und Programme werden dabei angehalten. Klappt das Aufwecken nicht, weck den PC am Gerät.")) return;
    btn.disabled = true;
    msg.textContent = "…";
    try {
      const d = await call("POST", "api/practice/" + t.id + "/run");
      if (d.started) msg.textContent = "Läuft …";
      else load();                                               // the result shows as "Letzter Lauf" in the fresh row
    } catch (e) { msg.textContent = e.message; }
    btn.disabled = false;
  }

  function row(t) {
    const state = t.mark ? t.mark.state : "open";
    const det = mk("details", null, "ptrow " + state + (t.available ? "" : " na"));
    det.open = expanded.has(t.id);
    det.ontoggle = () => { if (det.open) expanded.add(t.id); else expanded.delete(t.id); };
    const head = mk("summary"), title = mk("div");
    const meta = t.mark ? (t.mark.state === "ok" ? "klappt" : "Problem") + " · " + day(t.mark.at) + (t.mark.by ? " · " + t.mark.by : "")
      : t.available ? "offen" : "nicht verfügbar";
    title.append(mk("b", t.title), mk("div", meta, "muted"));
    head.append(mk("span", null, "stdot"), title);
    const body = mk("div", null, "ptbody"), msg = mk("div", null, "muted ptmsg");
    body.append(mk("p", t.how, "hint"));
    if (t.why) body.append(mk("p", t.why, "muted"));
    if (t.mark && t.mark.note) body.append(mk("p", "Notiz: " + t.mark.note, "muted"));
    if (t.run) body.append(mk("p", "Letzter Lauf " + when(t.run.at) + ": " + t.run.text, "ptlast " + (t.run.ok ? "ok" : "bad")));
    if (t.button && t.blocked) body.append(mk("p", t.blocked, "muted"));
    const btns = mk("div", null, "row ptbtns");
    if (t.button && !t.blocked && t.available) {
      const b = mk("button", t.button.label, "primary");
      b.type = "button";
      b.onclick = () => press(t, b, msg);
      btns.append(b);
    }
    if (t.link) {
      const b = mk("button", (t.link.sub && SUB[t.link.sub]) || TAB[t.link.tab] || "Öffnen");
      b.type = "button";
      b.onclick = () => go(t.link);
      btns.append(b);
    }
    const ok = mk("button", "Klappt"), bad = mk("button", "Klappt nicht");
    ok.type = bad.type = "button";
    ok.onclick = () => mark(t, "ok", "", msg);
    bad.onclick = () => {
      const note = prompt("Was ist passiert? (optional, hilft bei der Fehlersuche)", (t.mark && t.mark.note) || "");
      if (note !== null) mark(t, "problem", note, msg);
    };
    btns.append(ok, bad);
    if (t.mark) {
      const reset = mk("button", "Zurücksetzen", "linkbtn");
      reset.type = "button";
      reset.onclick = () => mark(t, null, "", msg);
      btns.append(reset);
    }
    body.append(btns, msg);
    det.append(head, body);
    return det;
  }

  function render(d) {
    list.textContent = "";
    for (const t of d.tests || []) list.append(row(t));
    const problems = (d.tests || []).filter(t => t.mark && t.mark.state === "problem").length;
    sum.textContent = d.done + " von " + d.total + " erledigt" + (problems ? " · " + problems + (problems === 1 ? " Problem" : " Probleme") : "");
    sum.className = problems ? "stsum bad" : d.done === d.total ? "stsum ok" : "muted";
    showRun(d.run);
  }

  async function load() {
    if (role !== "full") return;
    const my = ++loadId;
    try {
      const d = await call("GET", "api/practice");
      if (my === loadId) render(d);
    } catch (e) { if (my === loadId) { sum.textContent = "Praxistests nicht geladen: " + e.message; sum.className = "stsum bad"; } }
  }

  function showRun(r) {
    const fresh = r && (r.state === "running" || (r.ended && Date.now() / 1000 - r.ended < SHOW_DONE_S));
    for (const box of document.querySelectorAll(".ptrun")) {
      box.hidden = !fresh;
      if (!fresh) continue;
      box.className = "pendbox ptrun " + r.state;
      box.textContent = "Praxistest „" + r.label + "“: " + r.text;
    }
  }

  window.addEventListener("pcc:state", e => {
    const r = e.detail.practice_run;
    showRun(r);
    if (r && lastState === "running" && r.state !== "running" && active) load();
    lastState = r ? r.state : null;
  });

  function sync() {
    const on = !ctrl.hidden && !area.hidden;
    if (on === active) return;
    active = on;
    if (on) load();
  }
  const mo = new MutationObserver(sync);
  mo.observe(ctrl, { attributes: true, attributeFilter: ["hidden"] });
  mo.observe(area, { attributes: true, attributeFilter: ["hidden"] });
  window.addEventListener("pcc:pc", () => { loadId++; list.textContent = ""; expanded.clear(); lastState = null; active = false; sync(); });
})();
