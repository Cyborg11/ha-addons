"use strict";
// The land: pages of the parts, notes that need attention, and the two blocks (busiest programs, history) that move to where they fit.
// Opening a part moves the camera to its pad (pond.js), its page stands on the land.
(function () {
  const TITLE = { gpu: "Grafikkarte", cpu: "Prozessor", ram: "Arbeitsspeicher", disk: "Laufwerke", net: "Netzwerk", energy: "Strom", health: "Zustand", audio: "Ton", screen: "Bildschirm", input: "Eingabe", power: "Ein und aus" }, ORDER = Object.keys(TITLE), SHORT = { ram: "Speicher", disk: "Platten", net: "Netz", power: "Ein/Aus" }, CTRL = ["audio", "input", "power"];      // SHORT: as on the pads and keys
  const home = $("tk_home"), parts = $("tk_parts"), job = $("job"), jobHome = job.previousElementSibling;
  let part = "", want = "", snap = null, issues = null, from = null, rolled = 0;
  const has = id => role === "full" || !CTRL.includes(id);

  /* ---------------- Way back and to the neighbours ---------------- */
  const strip = mk("nav", null, "tk-strip"); strip.setAttribute("aria-label", "Teile des PCs"); parts.prepend(strip);
  function paintStrip() {
    strip.textContent = "";
    const add = (label, id, fn) => { const b = mk("button", null, id === part ? "on" : ""); b.type = "button"; if (!id) b.append(icon("left")); b.append(mk("span", label)); if (id === part) b.setAttribute("aria-current", "true"); b.onclick = fn; strip.append(b); return b; };
    add("Teich", "", () => closePart()).className = "back"; for (const id of ORDER) if (has(id)) add(SHORT[id] || TITLE[id], id, () => openPart(id));
    const on = strip.querySelector(".on"); if (on) strip.scrollLeft = Math.max(0, on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2);
  }

  /* ---------------- Blocks that move ---------------- */
  function move(what, home_, slot, pickNo) {
    const el = $(what), to = slot || $(home_); if (el.parentNode !== to) to.append(el);
    if (!slot) return;
    const b = $(what === "tk_top" ? "top_kinds" : "h_metric").children[pickNo]; if (b && b.getAttribute("aria-pressed") !== "true") b.click();
  }
  function blocks(page) {
    const top = page && page.querySelector('[data-slot="top"]'), hist = page && page.querySelector('[data-slot="hist"]');
    move("tk_top", "tk_top_home", top, top && top.dataset.kind); move("tk_hist", "tk_hist_home", hist, hist && hist.dataset.metric);
    if (top) $("top_box").open = true; else if (from !== null) { $("top_box").open = from; from = null; }
    if (page && page.dataset.part === "screen") $("tk_job").append(job); else jobHome.after(job);
  }

  function setPart(id) {
    if (id === part) return;
    const before = part, held = document.activeElement, keep = held && held !== document.body && ($("water").contains(held) || parts.contains(held) || home.contains(held));
    if (!before) { rolled = window.scrollY; from = $("top_box").open; }
    part = id; home.hidden = !!id; parts.hidden = !id;
    let page = null; for (const p of parts.querySelectorAll(".part")) { const on = p.dataset.part === id; p.hidden = !on; if (on) page = p; }
    blocks(page); if (id) paintStrip(); document.body.classList.toggle("tk-part", !!id);
    PccPond.focus(id); window.scrollTo(0, id ? 0 : rolled); layout();
    if (keep) { const f = id ? strip.querySelector(".on") : document.querySelector('#water [data-pad="' + before + '"], #tk_keys [data-do="part:' + before + '"]'); if (f) f.focus({ preventScroll: true }); }
  }
  // want is what was asked for. The page follows a moment later, and the back button (back.js) must not wait for that
  PccDesign.openPart = id => { if (!TITLE[id] || !has(id)) return; if (tab !== "dash") showTab("dash"); want = id; swap(() => setPart(want)); };
  PccDesign.closePart = () => { if (want) { want = ""; swap(() => setPart(want)); } };
  Object.defineProperty(PccDesign, "part", { get: () => want });
  document.addEventListener("keydown", e => {
    if (!part || tab !== "dash" || view !== "live" || e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".sheet:not([hidden]), #viewer:not([hidden])") || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.closest("[role=slider], .barrow, .rcpad")) return;
    const l = ORDER.filter(has), i = l.indexOf(part);
    if (e.key === "Escape") closePart(); else if (e.key === "ArrowRight") openPart(l[(i + 1) % l.length]); else if (e.key === "ArrowLeft") openPart(l[(i - 1 + l.length) % l.length]);
  });

  /* ---------------- Notes ---------------- */
  const tie = t => String(t).replace(/(\d) (?=%|°C|[KMGT]B\b|W\b)/g, "$1\u00a0"), GO = { shutdown: ["Der PC fährt in ", " herunter."], sleep: ["Der PC geht in ", " in den Ruhezustand."], standby: ["Der PC geht in ", " in den Energiesparmodus."] };
  let shown = "";
  const AFTER = { shutdown: "fährt der PC herunter.", sleep: "geht der PC in den Ruhezustand.", standby: "geht der PC in den Energiesparmodus." };
  function notes() {
    const p = snap && snap.power_plan, list = (issues || []).slice(0, 2).map(i => { const disk = /^disk-(full|low):/.test(i.id || "") && features.includes("steam") && role === "full"; return [i.text, i.level === "bad" ? "bad" : "warn", disk ? "Aufräumen" : "Ansehen", disk ? "clean" : "health"]; });
    if (p && p.timer && GO[p.timer.mode]) list.push([GO[p.timer.mode][0] + span(p.timer.left_s) + GO[p.timer.mode][1], "", role === "full" ? "Ändern" : "", "power"]); else if (p && p.after_job) list.push(["Nach dem letzten KI-Job " + (AFTER[p.after_job.mode] || AFTER.shutdown), "", role === "full" ? "Ändern" : "", "power"]);
    const now = JSON.stringify(list); if (now === shown) return; shown = now;
    const box = $("tk_notes"), at = [...box.querySelectorAll("button")].indexOf(document.activeElement);
    box.replaceChildren(...list.map(([text, cls, label, to]) => { const d = mk("div", null, "note " + cls); d.append(mk("span", tie(text))); if (label) { const b = mk("button", label, "linkbtn"); b.type = "button"; b.onclick = () => { if (to === "clean") { showTab("steam"); if (window.pccOpenCleanup) window.pccOpenCleanup(); } else openPart(to); }; d.append(b); } return d; }));
    if (at >= 0) (box.querySelectorAll("button")[at] || $("tk_keys").querySelector("button")).focus({ preventScroll: true });
  }

  /* ---------------- Events ---------------- */
  window.addEventListener("pcc:snap", e => { snap = e.detail; notes(); queueMicrotask(() => { $("tk_nojob").hidden = role === "full" || !job.hidden; }); });
  window.addEventListener("pcc:issues", e => { issues = e.detail; notes(); });
  window.addEventListener("pcc:pc", () => { snap = issues = null; notes(); PccDesign.closePart(); });
  // For screen readers: only a real change, not the uptime that counts on
  const SAID = { online: "PC läuft", offline: "PC ist aus", waking: "PC startet" }; let said = "";
  window.addEventListener("pcc:status", e => { if (e.detail !== "online") PccDesign.closePart(); if (said !== e.detail) { said = e.detail; $("tk_state").textContent = SAID[said] || ""; } });
  window.addEventListener("pcc:featureschange", () => { document.querySelectorAll("#tk_keys [data-do]").forEach(b => { b.hidden = !has(b.dataset.do.split(":")[1]); }); if (part) paintStrip(); });
})();
